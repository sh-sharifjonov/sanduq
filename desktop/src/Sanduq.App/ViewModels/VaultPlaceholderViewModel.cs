using CommunityToolkit.Mvvm.Input;
using Sanduq.App.Services;

namespace Sanduq.App.ViewModels;

/// <summary>Заглушка главного окна после разблокировки. Три колонки (UI.md §2) — следующая задача M3.</summary>
public sealed partial class VaultPlaceholderViewModel(
    INavigationService navigation,
    IVaultSession session,
    StatusBarViewModel statusBar)
    : ViewModelBase
{
    public int EntryCount => session.Current?.Data.Entries.Count ?? 0;

    /// <summary>Строка статуса синхронизации в слоте внизу экрана.</summary>
    public StatusBarViewModel StatusBar => statusBar;

    public override void OnNavigatedTo() => statusBar.Attach();

    public override void OnNavigatedFrom() => statusBar.Detach();

    [RelayCommand]
    private void Lock()
    {
        session.Lock();
        navigation.NavigateTo<UnlockViewModel>();
    }
}
