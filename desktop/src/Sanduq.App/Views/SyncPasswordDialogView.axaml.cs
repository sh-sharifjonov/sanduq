using Avalonia.Controls;
using Avalonia.Interactivity;

namespace Sanduq.App.Views;

public partial class SyncPasswordDialogView : UserControl
{
    public SyncPasswordDialogView() => InitializeComponent();

    /// <summary>Фокус сразу в поле пароля.</summary>
    protected override void OnLoaded(RoutedEventArgs e)
    {
        base.OnLoaded(e);
        PasswordBox.Focus();
    }
}
