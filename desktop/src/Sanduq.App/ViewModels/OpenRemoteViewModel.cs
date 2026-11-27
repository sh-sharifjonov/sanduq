using CommunityToolkit.Mvvm.ComponentModel;
using CommunityToolkit.Mvvm.Input;
using Sanduq.App.Resources;
using Sanduq.App.Services;
using Sanduq.Core;
using Sanduq.Sync;

namespace Sanduq.App.ViewModels;

/// <summary>
/// Первый запуск «нет локально, есть в Drive» (SYNC.md, таблица первого запуска): мастер-пароль →
/// <see cref="SyncEngine.OpenRemoteAsync"/> (download → <c>Vault.Open</c> → локальный файл и sync-state).
/// Argon2 — в фоне (vault ещё ничей). Существующий локальный файл не перезаписывается.
/// </summary>
public sealed partial class OpenRemoteViewModel(
    INavigationService navigation,
    SyncEngine engine,
    ILocalVaultStore store,
    IVaultSession session,
    IGoogleAccount account) : ViewModelBase
{
    [ObservableProperty]
    private string _password = "";

    [ObservableProperty]
    [NotifyCanExecuteChangedFor(nameof(OpenCommand), nameof(BackCommand))]
    private bool _isBusy;

    [ObservableProperty]
    private string? _errorMessage;

    private bool CanOpen() => !IsBusy;

    [RelayCommand(CanExecute = nameof(CanOpen))]
    private async Task OpenAsync()
    {
        if (IsBusy || Password.Length == 0) return;
        IsBusy = true;
        ErrorMessage = null;
        var password = Password;
        try
        {
            if (await store.ReadVaultAsync(CancellationToken.None) is not null)
            {
                ErrorMessage = SyncStrings.ErrorLocalVaultExists;
                return;
            }
            var vault = await Task.Run(() => engine.OpenRemoteAsync(password));
            if (vault is null)
            {
                ErrorMessage = SyncStrings.ErrorRemoteVaultGone;
                return;
            }
            session.Open(vault);
            try { await account.PersistPendingLoginAsync(CancellationToken.None); }
            catch (Platform.SecretStoreException) { }   // перенесёт SyncService при старте
            navigation.NavigateTo<VaultPlaceholderViewModel>();
        }
        catch (WrongPasswordException) { ErrorMessage = SyncStrings.ErrorWrongPassword; }
        catch (VaultException) { ErrorMessage = SyncStrings.ErrorRemoteUnreadable; }
        catch (RemoteStorageException e) { ErrorMessage = DescribeRemoteError(e.Kind); }
        catch (Exception e) when (e is HttpRequestException or TimeoutException) { ErrorMessage = SyncStrings.ErrorOffline; }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException) { ErrorMessage = SyncStrings.ErrorSaveFailed; }
        finally
        {
            Password = "";
            IsBusy = false;
        }
    }

    private bool CanGoBack() => !IsBusy;

    [RelayCommand(CanExecute = nameof(CanGoBack))]
    private void Back() => navigation.NavigateTo<WelcomeViewModel>();

    public override void OnNavigatedFrom() => Password = "";

    internal static string DescribeRemoteError(RemoteErrorKind kind) => kind switch
    {
        RemoteErrorKind.Unauthorized => SyncStrings.StatusAuthRequired,
        RemoteErrorKind.Forbidden => SyncStrings.ErrorAccessRevoked,
        _ => SyncStrings.ErrorOffline,
    };
}
