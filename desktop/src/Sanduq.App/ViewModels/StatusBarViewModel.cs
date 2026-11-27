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

    public StatusBarViewModel(ISyncService sync, TimeProvider time, IUiDispatcher ui)
    {
        _sync = sync;
        _time = time;
        _ui = ui;
    }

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

    public string Text => Format(Snapshot, _time.GetUtcNow());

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

    private void RefreshText() => OnPropertyChanged(nameof(Text));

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
