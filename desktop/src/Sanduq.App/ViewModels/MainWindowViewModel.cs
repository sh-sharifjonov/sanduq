using System.ComponentModel;
using Sanduq.App.Services;
using Sanduq.Sync;

namespace Sanduq.App.ViewModels;

/// <summary>Корень окна: показывает текущий экран из <see cref="INavigationService"/>.</summary>
public sealed class MainWindowViewModel : ViewModelBase
{
    private readonly INavigationService _navigation;
    private readonly ILocalVaultStore _store;

    public MainWindowViewModel(INavigationService navigation, ILocalVaultStore store)
    {
        _navigation = navigation;
        _store = store;
        _navigation.PropertyChanged += OnNavigationChanged;
    }

    public ViewModelBase? Current => _navigation.Current;

    /// <summary>Первый экран: есть локальный файл — разблокировка, нет — приветствие.</summary>
    public async Task StartAsync(CancellationToken ct = default)
    {
        if (_navigation.Current is not null) return;
        var json = await _store.ReadVaultAsync(ct);
        if (json is null) _navigation.NavigateTo<WelcomeViewModel>();
        else _navigation.NavigateTo<UnlockViewModel>();
    }

    private void OnNavigationChanged(object? sender, PropertyChangedEventArgs e)
    {
        if (e.PropertyName == nameof(INavigationService.Current)) OnPropertyChanged(nameof(Current));
    }
}
