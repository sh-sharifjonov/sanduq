using CommunityToolkit.Mvvm.ComponentModel;
using CommunityToolkit.Mvvm.Input;
using Sanduq.App.Resources;
using Sanduq.App.Services;
using Sanduq.Core;
using Sanduq.Sync;

namespace Sanduq.App.ViewModels;

/// <summary>
/// Разблокировка (UI.md §2, экран 3): Argon2id в фоне, кнопка заблокирована на время проверки,
/// ошибка без подробностей («Неверный пароль»). Введённый пароль стирается после каждой попытки.
/// </summary>
public sealed partial class UnlockViewModel(
    INavigationService navigation,
    IVaultFactory factory,
    ILocalVaultStore store,
    IVaultSession session) : ViewModelBase
{
    [ObservableProperty]
    private string _password = "";

    [ObservableProperty]
    [NotifyCanExecuteChangedFor(nameof(UnlockCommand))]
    private bool _isBusy;

    [ObservableProperty]
    private string? _errorMessage;

    private bool CanUnlock() => !IsBusy;

    [RelayCommand(CanExecute = nameof(CanUnlock))]
    private async Task UnlockAsync()
    {
        if (IsBusy || Password.Length == 0) return;   // повторный Enter/клик во время Argon2 — игнор

        IsBusy = true;
        ErrorMessage = null;
        var password = Password;
        try
        {
            var json = await store.ReadVaultAsync(CancellationToken.None);
            if (json is null)
            {
                ErrorMessage = Strings.ErrorVaultMissing;
                return;
            }

            var vault = await Task.Run(() => factory.Open(json, password));
            session.Open(vault);
            navigation.NavigateTo<VaultPlaceholderViewModel>();
        }
        catch (WrongPasswordException)
        {
            ErrorMessage = Strings.ErrorWrongPassword;
        }
        catch (VaultException)
        {
            ErrorMessage = Strings.ErrorVaultUnreadable;
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException)
        {
            ErrorMessage = Strings.ErrorVaultUnreadable;
        }
        finally
        {
            Password = "";
            IsBusy = false;
        }
    }

    public override void OnNavigatedFrom() => Password = "";
}
