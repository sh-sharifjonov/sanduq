using CommunityToolkit.Mvvm.ComponentModel;
using CommunityToolkit.Mvvm.Input;
using Sanduq.App.Resources;
using Sanduq.App.Services;

namespace Sanduq.App.ViewModels;

/// <summary>Первый запуск (UI.md §2, экран 1).</summary>
public sealed partial class WelcomeViewModel(INavigationService navigation) : ViewModelBase
{
    /// <summary>Подсказка под кнопками (пока — только заглушка входа через Google).</summary>
    [ObservableProperty]
    private string? _infoMessage;

    [RelayCommand]
    private void CreateVault() => navigation.NavigateTo<CreateVaultViewModel>();

    /// <summary>Заглушка: вход через Google и первый запуск по SYNC.md подключит задача синхронизации.</summary>
    [RelayCommand]
    private void SignInWithGoogle() => InfoMessage = Strings.WelcomeGoogleUnavailable;
}
