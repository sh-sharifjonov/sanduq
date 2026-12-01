using System.Globalization;
using CommunityToolkit.Mvvm.ComponentModel;
using CommunityToolkit.Mvvm.Input;
using Sanduq.App.Resources;
using Sanduq.App.Services;
using Sanduq.Sync;

namespace Sanduq.App.ViewModels;

/// <summary>
/// Строка статуса синхронизации внизу главного экрана (UI.md §2). <see cref="Attach"/> — экран показан
/// (хранилище открыто): запускает <see cref="ISyncService"/> (если ещё не запущен); <see cref="Detach"/> — уход с
/// экрана: отписка и закрытие диалогов. Синк при этом продолжается (например, в Настройках) — его останавливает
/// блокировка хранилища (<see cref="IVaultSession.Locked"/> → <see cref="ISyncService.Stop"/>).
/// Текст «N мин назад» / «повтор через N с» обновляется раз в секунду.
/// </summary>
public sealed partial class StatusBarViewModel : ViewModelBase, IDisposable
{
    /// <summary>Сколько ждать входа в браузере, прежде чем отменить.</summary>
    public static readonly TimeSpan SignInTimeout = TimeSpan.FromMinutes(5);
    private static readonly TimeSpan Tick = TimeSpan.FromSeconds(1);

    private readonly ISyncService _sync;
    private readonly TimeProvider _time;
    private readonly IUiDispatcher _ui;
    private ITimer? _tick;
    private bool _attached;
    private CancellationTokenSource? _signInCts;

    /// <summary>Длиннее — адрес обрезается с «…».</summary>
    public const int MaxEmailLength = 24;

    private readonly ToastViewModel? _toast;
    private readonly IIdleCountdown? _idle;
    private readonly IGoogleAccount? _account;
    private int _visibleEntries, _totalEntries;
    private bool _hasCounts;

    public StatusBarViewModel(ISyncService sync, TimeProvider time, IUiDispatcher ui,
        ToastViewModel? toast = null, IIdleCountdown? idle = null, IGoogleAccount? account = null)
    {
        _sync = sync;
        _time = time;
        _ui = ui;
        _toast = toast;
        _idle = idle;
        _account = account;
    }

    /// <summary>Число записей в списке (после фильтра) и всего; вызывает <see cref="VaultViewModel"/>.</summary>
    public void SetEntryCounts(int visible, int total)
    {
        _visibleEntries = visible;
        _totalEntries = total;
        _hasCounts = true;
        OnPropertyChanged(nameof(RightText));
    }

    /// <summary>
    /// Правая часть: «X из Y записей · аккаунт · Автоблок m:ss»; недоступные части пропускаются.
    /// </summary>
    public string RightText
    {
        get
        {
            var culture = CultureInfo.CurrentCulture;
            var parts = new List<string>(3);
            if (_hasCounts) parts.Add(string.Format(culture, SyncStrings.StatusEntriesCount, _visibleEntries, _totalEntries));
            if (ShortEmail(_account?.Email) is { } email) parts.Add(email);
            if (_idle?.IdleRemaining is { } left)
            {
                var secs = (int)Math.Ceiling(left.TotalSeconds);
                parts.Add(string.Format(culture, SyncStrings.StatusAutoLock, secs / 60, secs % 60));
            }
            return string.Join(SyncStrings.StatusRightSeparator, parts);
        }
    }

    public bool HasRightText => RightText.Length > 0;

    internal static string? ShortEmail(string? email)
    {
        if (string.IsNullOrWhiteSpace(email)) return null;
        email = email.Trim();
        return email.Length <= MaxEmailLength ? email : email[..(MaxEmailLength - 1)] + "…";
    }

    /// <summary>Идёт ли показ сообщения о копировании вместо статуса синка.</summary>
    public bool IsCopyMessage => _toast is { IsVisible: true } && !string.IsNullOrEmpty(_toast.Message);

    [ObservableProperty]
    private SyncPasswordDialogViewModel? _passwordDialog;

    [ObservableProperty]
    [NotifyCanExecuteChangedFor(nameof(ConfirmRecreateCommand))]
    private bool _isConfirmingRecreate;

    [ObservableProperty]
    [NotifyCanExecuteChangedFor(nameof(ActionCommand), nameof(SyncCommand))]
    private bool _isSigningIn;

    [ObservableProperty]
    private string? _errorMessage;

    public SyncSnapshot Snapshot => _sync.Snapshot;
    public SyncIndicator Indicator => Snapshot.Indicator;
    public bool IsSyncing => Snapshot.IsSyncing;

    /// <summary>Успешное состояние (зелёная точка).</summary>
    public bool IsOk => !IsSyncing && Indicator == SyncIndicator.Synced;

    /// <summary>Нужна реакция пользователя или синк невозможен (⚠).</summary>
    public bool IsWarning => !IsSyncing && Indicator is not (SyncIndicator.Synced or SyncIndicator.Offline
        or SyncIndicator.NeverSynced or SyncIndicator.Inactive);

    public string Text => IsCopyMessage ? CopyText(_toast!) : Format(Snapshot, _time.GetUtcNow());

    private static string CopyText(ToastViewModel toast) => toast.HasCountdown && !string.IsNullOrEmpty(toast.Detail)
        ? string.Format(CultureInfo.CurrentCulture, SyncStrings.StatusCopyMessage, toast.Message, toast.Detail)
        : toast.Message;

    /// <summary>Текст кнопки действия для состояния; <c>null</c> — кнопки нет.</summary>
    public string? ActionText => Indicator switch
    {
        SyncIndicator.NotSignedIn or SyncIndicator.AuthRequired => SyncStrings.ActionSignIn,
        SyncIndicator.AccessRevoked => SyncStrings.ActionSignInAgain,
        SyncIndicator.NeedsPassword => SyncStrings.ActionEnterPassword,
        SyncIndicator.RemoteMissing => SyncStrings.ActionRecreate,
        _ => null,
    };

    public bool HasAction => ActionText is not null && !IsSyncing;

    /// <summary>Вход в браузере не завершён.</summary>
    public string SigningInText => SyncStrings.SigningIn;

    /// <summary>Запуск синка из последнего <see cref="Attach"/> (тесты ждут его).</summary>
    internal Task Started { get; private set; } = Task.CompletedTask;

    public void Attach()
    {
        if (_attached) return;
        _attached = true;
        _sync.SnapshotChanged += OnSnapshotChanged;
        _tick = _time.CreateTimer(_ => _ui.Post(RefreshText), null, Tick, Tick);
        if (_toast is not null) _toast.PropertyChanged += OnToastChanged;
        Refresh();
        Started = _sync.StartAsync();
    }

    public void Detach()
    {
        if (!_attached) return;
        _attached = false;
        _sync.SnapshotChanged -= OnSnapshotChanged;
        _tick?.Dispose();
        _tick = null;
        if (_toast is not null) _toast.PropertyChanged -= OnToastChanged;
        _signInCts?.Cancel();
        CloseDialogs();
    }

    public override void OnNavigatedTo() => Attach();
    public override void OnNavigatedFrom() => Detach();
    public void Dispose() => Detach();

    private bool CanSync() => !IsSyncing && !IsSigningIn && _sync.IsStarted;

    [RelayCommand(CanExecute = nameof(CanSync))]
    private Task SyncAsync() => _sync.SyncNowAsync();

    private bool CanAct() => HasAction && !IsSigningIn;

    [RelayCommand(CanExecute = nameof(CanAct))]
    private async Task ActionAsync()
    {
        switch (Indicator)
        {
            case SyncIndicator.NotSignedIn or SyncIndicator.AuthRequired or SyncIndicator.AccessRevoked:
                await SignInAsync();
                break;
            case SyncIndicator.NeedsPassword:
                IsConfirmingRecreate = false;
                PasswordDialog = new SyncPasswordDialogViewModel(_sync, () => PasswordDialog = null);
                break;
            case SyncIndicator.RemoteMissing:
                PasswordDialog = null;
                IsConfirmingRecreate = true;
                break;
        }
    }

    private bool CanConfirmRecreate() => IsConfirmingRecreate;

    [RelayCommand(CanExecute = nameof(CanConfirmRecreate))]
    private async Task ConfirmRecreateAsync()
    {
        IsConfirmingRecreate = false;
        await _sync.RecreateRemoteAsync();
    }

    [RelayCommand]
    private void CancelRecreate() => IsConfirmingRecreate = false;

    [RelayCommand]
    private void CancelSignIn() => _signInCts?.Cancel();

    private async Task SignInAsync()
    {
        ErrorMessage = null;
        IsSigningIn = true;
        using var cts = new CancellationTokenSource(SignInTimeout);
        _signInCts = cts;
        try
        {
            await _sync.SignInAsync(cts.Token);
        }
        catch (OAuthConfigException) { ErrorMessage = SyncStrings.ErrorOAuthNotConfigured; }
        catch (OperationCanceledException) { ErrorMessage = SyncStrings.ErrorSignInCancelled; }
        // Отказ в браузере, сбой token endpoint, хранилище секретов: подробности не показываем (в них может быть ответ сервера).
        catch (Exception) { ErrorMessage = SyncStrings.ErrorSignInFailed; }
        finally
        {
            _signInCts = null;
            IsSigningIn = false;
        }
    }

    /// <summary>Текст строки для состояния (UI.md §2).</summary>
    internal static string Format(SyncSnapshot s, DateTimeOffset now)
    {
        var culture = CultureInfo.CurrentCulture;
        if (s.IsSyncing) return SyncStrings.StatusSyncing;
        switch (s.Indicator)
        {
            case SyncIndicator.Synced when s.LastSyncedAt is { } at:
                var ago = now - at;
                if (ago < TimeSpan.FromMinutes(1)) return SyncStrings.StatusSyncedJustNow;
                if (ago < TimeSpan.FromHours(1))
                    return string.Format(culture, SyncStrings.StatusSyncedMinutes, (int)ago.TotalMinutes);
                if (ago < TimeSpan.FromDays(1))
                    return string.Format(culture, SyncStrings.StatusSyncedHours, (int)ago.TotalHours);
                return string.Format(culture, SyncStrings.StatusSyncedAt, at.ToLocalTime());
            case SyncIndicator.Synced or SyncIndicator.NeverSynced or SyncIndicator.Inactive:
                return SyncStrings.StatusNeverSynced;
            case SyncIndicator.Offline:
                if (s.RetryAt is not { } retryAt || retryAt <= now) return SyncStrings.StatusOffline;
                var left = retryAt - now;
                return left < TimeSpan.FromMinutes(1)
                    ? string.Format(culture, SyncStrings.StatusOfflineRetrySeconds, (int)Math.Ceiling(left.TotalSeconds))
                    : string.Format(culture, SyncStrings.StatusOfflineRetryMinutes, (int)Math.Ceiling(left.TotalMinutes));
            case SyncIndicator.NotSignedIn: return SyncStrings.StatusNotSignedIn;
            case SyncIndicator.AuthRequired: return SyncStrings.StatusAuthRequired;
            case SyncIndicator.AccessRevoked: return SyncStrings.StatusAccessRevoked;
            case SyncIndicator.NeedsPassword: return SyncStrings.StatusNeedsPassword;
            case SyncIndicator.RemoteMissing: return SyncStrings.StatusRemoteMissing;
            case SyncIndicator.DifferentVault: return SyncStrings.StatusDifferentVault;
            case SyncIndicator.UpdateRequired: return SyncStrings.StatusUpdateRequired;
            case SyncIndicator.RemoteCorrupted: return SyncStrings.StatusRemoteCorrupted;
            default: return SyncStrings.StatusFailed;
        }
    }

    private void OnSnapshotChanged(object? sender, EventArgs e)
    {
        // Диалоги — только для своего состояния: пароль подошёл / файл вернулся — закрыть.
        if (Indicator != SyncIndicator.NeedsPassword && PasswordDialog is { IsBusy: false }) PasswordDialog = null;
        if (Indicator != SyncIndicator.RemoteMissing) IsConfirmingRecreate = false;
        Refresh();
    }

    private void CloseDialogs()
    {
        PasswordDialog?.OnNavigatedFrom();
        PasswordDialog = null;
        IsConfirmingRecreate = false;
    }

    private void RefreshText()
    {
        OnPropertyChanged(nameof(Text));
        OnPropertyChanged(nameof(IsCopyMessage));
        OnPropertyChanged(nameof(RightText));
        OnPropertyChanged(nameof(HasRightText));
    }

    private void OnToastChanged(object? sender, System.ComponentModel.PropertyChangedEventArgs e) => RefreshText();

    private void Refresh()
    {
        OnPropertyChanged(nameof(Snapshot));
        OnPropertyChanged(nameof(Indicator));
        OnPropertyChanged(nameof(IsSyncing));
        OnPropertyChanged(nameof(IsOk));
        OnPropertyChanged(nameof(IsWarning));
        OnPropertyChanged(nameof(Text));
        OnPropertyChanged(nameof(ActionText));
        OnPropertyChanged(nameof(HasAction));
        SyncCommand.NotifyCanExecuteChanged();
        ActionCommand.NotifyCanExecuteChanged();
    }
}
