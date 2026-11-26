using Avalonia.Interactivity;
using Avalonia.Controls;

namespace Sanduq.App.Views;

public partial class CreateVaultView : UserControl
{
    public CreateVaultView() => InitializeComponent();

    /// <summary>Фокус сразу в поле пароля.</summary>
    protected override void OnLoaded(RoutedEventArgs e)
    {
        base.OnLoaded(e);
        PasswordBox.Focus();
    }
}
