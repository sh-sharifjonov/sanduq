using System.Globalization;
using CommunityToolkit.Mvvm.ComponentModel;
using CommunityToolkit.Mvvm.Input;
using Sanduq.App.Resources;
using Sanduq.App.Services;
using Sanduq.Core;
using Sanduq.Sync;

namespace Sanduq.App.ViewModels;

/// <summary>
/// Создание хранилища (UI.md §2, экран 2; SECURITY.md §2): пароль ×2, ≥ 12 символов, индикатор стойкости,
/// подтверждение «пароль нельзя восстановить». Argon2id — в фоне.
/// </summary>
public sealed partial class CreateVaultViewModel(
    INavigationService navigation,
    IVaultFactory factory,
    ILocalVaultStore store,
    IVaultSession session) : ViewModelBase
{
    [ObservableProperty]
    [NotifyPropertyChangedFor(nameof(StrengthScore), nameof(StrengthLevel), nameof(StrengthText),
        nameof(Segment1), nameof(Segment2), nameof(Segment3), nameof(Segment4),
        nameof(IsWeak), nameof(IsMedium), nameof(IsStrong))]
    private string _password = "";

    [ObservableProperty]
    private string _confirmPassword = "";

    [ObservableProperty]
    private bool _acknowledged;

    [ObservableProperty]
    [NotifyCanExecuteChangedFor(nameof(CreateCommand), nameof(BackCommand))]
    private bool _isBusy;

    [ObservableProperty]
    private string? _errorMessage;

    public int MinLength => PasswordStrength.MinLength;

    public int StrengthScore => PasswordStrength.Score(Password);
    public PasswordStrengthLevel StrengthLevel => PasswordStrength.Level(Password);
    public bool Segment1 => StrengthScore >= 1;
    public bool Segment2 => StrengthScore >= 2;
    public bool Segment3 => StrengthScore >= 3;
    public bool Segment4 => StrengthScore >= 4;
    public bool IsWeak => StrengthLevel == PasswordStrengthLevel.Weak;
    public bool IsMedium => StrengthLevel == PasswordStrengthLevel.Medium;
    public bool IsStrong => StrengthLevel == PasswordStrengthLevel.Strong;

    public string StrengthText => StrengthLevel switch
    {
        PasswordStrengthLevel.Weak => Strings.StrengthWeak,
        PasswordStrengthLevel.Medium => Strings.StrengthMedium,
        PasswordStrengthLevel.Strong => Strings.StrengthStrong,
        _ => "",
    };

    private bool CanCreate() => !IsBusy;

    [RelayCommand(CanExecute = nameof(CanCreate))]
    private async Task CreateAsync()
    {
        if (IsBusy) return;   // повторный клик во время Argon2 (дублирует CanExecute на случай прямого вызова)
        ErrorMessage = Validate();
        if (ErrorMessage is not null) return;

        IsBusy = true;
        Vault? vault = null;
        try
        {
            if (await store.ReadVaultAsync(CancellationToken.None) is not null)
            {
                ErrorMessage = Strings.ErrorVaultAlreadyExists;   // никогда не перезаписываем существующий файл
                return;
            }

            var password = Password;
            vault = await Task.Run(() => factory.Create(password));
            ClearPasswords();

            var created = vault;
            var json = await Task.Run(created.Save);
            await store.WriteVaultAsync(json, CancellationToken.None);
            // Ещё не загружено в Drive: первый синк загрузит его сразу (SYNC.md).
            await store.WriteStateAsync(SyncState.Empty with { Dirty = true }, CancellationToken.None);

            session.Open(vault);
            vault = null;
            navigation.NavigateTo<VaultPlaceholderViewModel>();
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException)
        {
            ErrorMessage = Strings.ErrorSaveFailed;
        }
        finally
        {
            vault?.Dispose();
            IsBusy = false;
        }
    }

    private bool CanGoBack() => !IsBusy;

    [RelayCommand(CanExecute = nameof(CanGoBack))]
    private void Back() => navigation.NavigateTo<WelcomeViewModel>();

    public override void OnNavigatedFrom() => ClearPasswords();

    private string? Validate()
    {
        if (Password.Length < PasswordStrength.MinLength)
            return string.Format(CultureInfo.CurrentCulture, Strings.ErrorPasswordTooShort, PasswordStrength.MinLength);
        if (!string.Equals(Password, ConfirmPassword, StringComparison.Ordinal))
            return Strings.ErrorPasswordsMismatch;
        if (!Acknowledged)
            return Strings.ErrorAcknowledgeRequired;
        return null;
    }

    private void ClearPasswords()
    {
        Password = "";
        ConfirmPassword = "";
    }
}
