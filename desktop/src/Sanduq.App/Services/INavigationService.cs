using CommunityToolkit.Mvvm.ComponentModel;
using Microsoft.Extensions.DependencyInjection;
using Sanduq.App.ViewModels;

namespace Sanduq.App.Services;

/// <summary>Смена экранов в главном окне. ViewModel'и экранов — transient из DI.</summary>
public interface INavigationService : System.ComponentModel.INotifyPropertyChanged
{
    ViewModelBase? Current { get; }

    /// <summary>Показать экран <typeparamref name="T"/>; предыдущему вызывается <see cref="ViewModelBase.OnNavigatedFrom"/>.</summary>
    T NavigateTo<T>() where T : ViewModelBase;
}

public sealed partial class NavigationService(IServiceProvider services) : ObservableObject, INavigationService
{
    [ObservableProperty]
    private ViewModelBase? _current;

    public T NavigateTo<T>() where T : ViewModelBase
    {
        var next = services.GetRequiredService<T>();
        var previous = Current;
        Current = next;
        previous?.OnNavigatedFrom();
        next.OnNavigatedTo();
        return next;
    }
}
