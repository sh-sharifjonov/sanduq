using CommunityToolkit.Mvvm.ComponentModel;

namespace Sanduq.App.ViewModels;

public abstract class ViewModelBase : ObservableObject
{
    /// <summary>Экран показан.</summary>
    public virtual void OnNavigatedTo() { }

    /// <summary>Экран скрыт: экраны с паролями здесь их стирают.</summary>
    public virtual void OnNavigatedFrom() { }
}
