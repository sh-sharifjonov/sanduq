using CommunityToolkit.Mvvm.ComponentModel;
using CommunityToolkit.Mvvm.Input;
using Sanduq.App.Resources;
using Sanduq.App.Services;
using Sanduq.Sync;

namespace Sanduq.App.ViewModels;

/// <summary>
/// Первый запуск (UI.md §2, экран 1): «Войти через Google» → вход в браузере → по таблице первого запуска
/// SYNC.md: в Drive есть хранилище — экран пароля (<see cref="OpenRemoteViewModel"/>), нет — подсказка
/// создать новое (первый синк загрузит его). Без <c>sanduq.oauth.json</c> — сообщение со ссылкой на GOOGLE_SETUP.md.
/// </summary>
public sealed partial class WelcomeViewModel(INavigationService navigation, IGoogleAccount account) : ViewModelBase
{
    /// <summary>Подсказка или ошибка под кнопками.</summary>
    [ObservableProperty]
    private string? _infoMessage;

    [ObservableProperty]
    [NotifyCanExecuteChangedFor(nameof(SignInWithGoogleCommand), nameof(CreateVaultCommand))]
    private bool _isSigningIn;

    private CancellationTokenSource? _signInCts;

    private bool CanAct() => !IsSigningIn;

    [RelayCommand(CanExecute = nameof(CanAct))]
    private void CreateVault() => navigation.NavigateTo<CreateVaultViewModel>();

    [RelayCommand(CanExecute = nameof(CanAct))]
    private async Task SignInWithGoogleAsync()
    {
        if (IsSigningIn) return;
        InfoMessage = null;
        try { account.EnsureConfigured(); }
        catch (OAuthConfigException)
        {
            InfoMessage = SyncStrings.ErrorOAuthNotConfigured;
            return;
        }

        IsSigningIn = true;
        using var cts = new CancellationTokenSource(StatusBarViewModel.SignInTimeout);
        _signInCts = cts;
        try
        {
            await account.SignInAsync(cts.Token);
            var remote = account.Remote ?? throw new InvalidOperationException("Sign-in did not connect Drive.");
            if (await remote.GetInfoAsync(cts.Token) is null) InfoMessage = SyncStrings.WelcomeNoRemoteVault;
            else navigation.NavigateTo<OpenRemoteViewModel>();
        }
        catch (OAuthConfigException) { InfoMessage = SyncStrings.ErrorOAuthNotConfigured; }
        catch (OperationCanceledException) { InfoMessage = SyncStrings.ErrorSignInCancelled; }
        catch (RemoteStorageException e) { InfoMessage = OpenRemoteViewModel.DescribeRemoteError(e.Kind); }
        catch (Exception e) when (e is HttpRequestException or TimeoutException) { InfoMessage = SyncStrings.ErrorOffline; }
        // Отказ в браузере, ответ token endpoint и т. п.: подробности не показываем.
        catch (Exception) { InfoMessage = SyncStrings.ErrorSignInFailed; }
        finally
        {
            _signInCts = null;
            IsSigningIn = false;
        }
    }

    [RelayCommand]
    private void CancelSignIn() => _signInCts?.Cancel();

    public override void OnNavigatedFrom() => _signInCts?.Cancel();
}
