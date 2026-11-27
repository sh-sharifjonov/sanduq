using System.Globalization;
using System.Text;
using CommunityToolkit.Mvvm.ComponentModel;
using CommunityToolkit.Mvvm.Input;
using Sanduq.App.Resources;
using Sanduq.App.Services;
using Sanduq.Core;
using Sanduq.Platform;
using Sanduq.Sync;

namespace Sanduq.App.ViewModels;

/// <summary>Вариант темы в списке.</summary>
public sealed record ThemeOption(AppTheme Value, string Label)
{
    public override string ToString() => Label;
}

/// <summary>Строка блока «что поддерживается на этом устройстве».</summary>
public sealed record SupportItem(string Title, string Status, bool Supported);

/// <summary>
/// Настройки (UI.md §2, экран 7; SECURITY.md §4): таймауты автоблокировки и буфера, тема (сразу), смена
/// мастер-пароля (Argon2id в фоне), выход из Google, экспорт <c>.sanduq</c>, что поддерживается на устройстве.
/// Изменение таймаута или темы сохраняется сразу.
/// </summary>
public sealed partial class SettingsViewModel : ViewModelBase
{
    private readonly INavigationService _navigation;
    private readonly ISettingsService _settings;
    private readonly IThemeService _theme;
    private readonly IVaultFactory _factory;
    private readonly ILocalVaultStore _store;
    private readonly IVaultSession _session;
    private readonly GoogleSignOutService _signOut;
    private readonly IFileSaveDialog _saveDialog;
    private readonly bool _loading;
    private Task _pendingSave = Task.CompletedTask;

    public SettingsViewModel(
        INavigationService navigation,
        ISettingsService settings,
        IThemeService theme,
        IVaultFactory factory,
        ILocalVaultStore store,
        IVaultSession session,
        GoogleSignOutService signOut,
        IFileSaveDialog saveDialog,
        ISecretStore secrets,
        ISessionLockMonitor lockMonitor,
        IClipboardSupportInfo clipboard)
    {
        _navigation = navigation;
        _settings = settings;
        _theme = theme;
        _factory = factory;
        _store = store;
        _session = session;
        _signOut = signOut;
        _saveDialog = saveDialog;

        ThemeOptions =
        [
            new(AppTheme.System, Strings.ThemeSystem),
            new(AppTheme.Light, Strings.ThemeLight),
            new(AppTheme.Dark, Strings.ThemeDark),
        ];
        SupportItems =
        [
            new(Strings.SupportSecretStore,
                secrets.IsOsBacked ? Strings.SupportSecretStoreOs : Strings.SupportSecretStoreFallback, secrets.IsOsBacked),
            new(Strings.SupportSessionLock,
                lockMonitor.IsSupported ? Strings.SupportYes : Strings.SupportNo, lockMonitor.IsSupported),
            new(Strings.SupportClipboard, clipboard.IsSecretMarkerSupported switch
            {
                true => Strings.SupportYes,
                false => Strings.SupportNo,
                null => Strings.SupportUnknown,
            }, clipboard.IsSecretMarkerSupported == true),
        ];

        _loading = true;
        var current = settings.Current;
        IdleLockMinutes = current.IdleLockMinutes;
        ClipboardClearSeconds = current.ClipboardClearSeconds;
        SelectedTheme = ThemeOptions.First(o => o.Value == current.Theme);
        _loading = false;
    }

    // --- Таймауты и тема ---

    public int MinIdleLockMinutes => AppSettings.MinIdleLockMinutes;
    public int MaxIdleLockMinutes => AppSettings.MaxIdleLockMinutes;
    public int MinClipboardClearSeconds => AppSettings.MinClipboardClearSeconds;
    public int MaxClipboardClearSeconds => AppSettings.MaxClipboardClearSeconds;

    /// <summary>NumericUpDown работает с <c>decimal?</c>.</summary>
    [ObservableProperty]
    private decimal? _idleLockMinutes;

    [ObservableProperty]
    private decimal? _clipboardClearSeconds;

    public IReadOnlyList<ThemeOption> ThemeOptions { get; }

    [ObservableProperty]
    private ThemeOption? _selectedTheme;

    [ObservableProperty]
    private string? _settingsError;

    /// <summary>Последнее сохранение настроек (для тестов и закрытия экрана).</summary>
    public Task PendingSave => _pendingSave;

    partial void OnIdleLockMinutesChanged(decimal? value) => SaveSettings();

    partial void OnClipboardClearSecondsChanged(decimal? value) => SaveSettings();

    partial void OnSelectedThemeChanged(ThemeOption? value)
    {
        if (value is null || _loading) return;
        _theme.Apply(value.Value);   // сразу, без перезапуска (UI.md §1)
        SaveSettings();
    }

    private void SaveSettings()
    {
        if (_loading) return;
        var current = _settings.Current;
        var next = current with
        {
            IdleLockMinutes = IdleLockMinutes is { } m ? (int)Math.Round(m) : current.IdleLockMinutes,
            ClipboardClearSeconds = ClipboardClearSeconds is { } s ? (int)Math.Round(s) : current.ClipboardClearSeconds,
            Theme = SelectedTheme?.Value ?? current.Theme,
        };
        var previous = _pendingSave;
        _pendingSave = SaveAfterAsync(previous, next);
    }

    private async Task SaveAfterAsync(Task previous, AppSettings next)
    {
        await previous;
        try
        {
            await _settings.SaveAsync(next);
            SettingsError = null;
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException)
        {
            SettingsError = Strings.ErrorSettingsSaveFailed;
        }
    }

    // --- Смена мастер-пароля ---

    [ObservableProperty]
    private string _oldPassword = "";

    [ObservableProperty]
    private string _newPassword = "";

    [ObservableProperty]
    private string _confirmNewPassword = "";

    [ObservableProperty]
    [NotifyCanExecuteChangedFor(nameof(ChangePasswordCommand))]
    private bool _isChangingPassword;

    [ObservableProperty]
    private string? _passwordError;

    [ObservableProperty]
    private string? _passwordMessage;

    private bool CanChangePassword() => !IsChangingPassword;

    /// <summary>
    /// Проверить текущий пароль (Argon2id по локальному файлу), затем <see cref="Vault.ChangePassword"/> (новый
    /// salt/KEK, тот же vault key, параметры KDF прежние), сохранить файл и пометить «есть правки» для синка.
    /// </summary>
    [RelayCommand(CanExecute = nameof(CanChangePassword))]
    private async Task ChangePasswordAsync()
    {
        if (IsChangingPassword) return;
        PasswordMessage = null;
        PasswordError = ValidatePasswords();
        if (PasswordError is not null) return;

        IsChangingPassword = true;
        var oldPassword = OldPassword;
        var newPassword = NewPassword;
        try
        {
            if (_session.Current is not { IsLocked: false } vault)
            {
                PasswordError = Strings.ErrorVaultLocked;
                return;
            }
            var json = await _store.ReadVaultAsync(CancellationToken.None);
            if (json is null)
            {
                PasswordError = Strings.ErrorVaultMissing;
                return;
            }

            try
            {
                using var check = await Task.Run(() => _factory.Open(json, oldPassword));
            }
            catch (WrongPasswordException)
            {
                PasswordError = Strings.ErrorWrongCurrentPassword;
                return;
            }

            string newJson;
            try
            {
                newJson = await Task.Run(() =>
                {
                    vault.ChangePassword(newPassword);
                    return vault.Save();
                });
            }
            catch (InvalidOperationException) when (vault.IsLocked)
            {
                PasswordError = Strings.ErrorVaultLocked;
                return;
            }
            // Автоблокировка во время Argon2 могла затереть ключ посреди Save — такой результат не пишем.
            if (vault.IsLocked)
            {
                PasswordError = Strings.ErrorVaultLocked;
                return;
            }
            await _store.WriteVaultAsync(newJson, CancellationToken.None);
            var state = await _store.ReadStateAsync(CancellationToken.None);
            await _store.WriteStateAsync(state with { Dirty = true }, CancellationToken.None);
            PasswordMessage = Strings.PasswordChanged;
        }
        catch (VaultException)
        {
            PasswordError = Strings.ErrorVaultUnreadable;
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException)
        {
            PasswordError = Strings.ErrorSaveFailed;
        }
        finally
        {
            ClearPasswords();
            IsChangingPassword = false;
        }
    }

    private string? ValidatePasswords()
    {
        if (OldPassword.Length == 0) return Strings.ErrorCurrentPasswordRequired;
        if (NewPassword.Length < PasswordStrength.MinLength)
            return string.Format(CultureInfo.CurrentCulture, Strings.ErrorPasswordTooShort, PasswordStrength.MinLength);
        if (!string.Equals(NewPassword, ConfirmNewPassword, StringComparison.Ordinal))
            return Strings.ErrorPasswordsMismatch;
        return null;
    }

    private void ClearPasswords()
    {
        OldPassword = "";
        NewPassword = "";
        ConfirmNewPassword = "";
    }

    // --- Аккаунт Google ---

    [ObservableProperty]
    [NotifyCanExecuteChangedFor(nameof(SignOutCommand))]
    private bool _isSigningOut;

    [ObservableProperty]
    private string? _accountMessage;

    private bool CanSignOut() => !IsSigningOut;

    [RelayCommand(CanExecute = nameof(CanSignOut))]
    private async Task SignOutAsync()
    {
        IsSigningOut = true;
        try
        {
            await _signOut.SignOutAsync();
            AccountMessage = Strings.SignedOut;
        }
        catch (SecretStoreException)
        {
            AccountMessage = Strings.ErrorSignOutFailed;
        }
        finally { IsSigningOut = false; }
    }

    // --- Экспорт ---

    public const string ExportFileName = "vault.sanduq";

    [ObservableProperty]
    [NotifyCanExecuteChangedFor(nameof(ExportCommand))]
    private bool _isExporting;

    [ObservableProperty]
    private string? _exportMessage;

    private bool CanExport() => !IsExporting;

    /// <summary>Копия зашифрованного локального файла как есть (без расшифровки).</summary>
    [RelayCommand(CanExecute = nameof(CanExport))]
    private async Task ExportAsync()
    {
        IsExporting = true;
        ExportMessage = null;
        try
        {
            var json = await _store.ReadVaultAsync(CancellationToken.None);
            if (json is null)
            {
                ExportMessage = Strings.ErrorVaultMissing;
                return;
            }
            await using var stream = await _saveDialog.OpenSaveStreamAsync(ExportFileName);
            if (stream is null) return;   // отмена
            var bytes = new UTF8Encoding(encoderShouldEmitUTF8Identifier: false).GetBytes(json);
            await stream.WriteAsync(bytes);
            await stream.FlushAsync();
            ExportMessage = Strings.ExportDone;
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException)
        {
            ExportMessage = Strings.ErrorExportFailed;
        }
        finally { IsExporting = false; }
    }

    // --- Что поддерживается ---

    public IReadOnlyList<SupportItem> SupportItems { get; }

    // --- Навигация ---

    /// <summary>Назад к хранилищу (главный экран после разблокировки).</summary>
    [RelayCommand]
    private void Back() => _navigation.NavigateTo<VaultPlaceholderViewModel>();

    public override void OnNavigatedFrom() => ClearPasswords();
}
