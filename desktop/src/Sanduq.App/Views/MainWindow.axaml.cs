using Avalonia.Controls;
using Sanduq.App.ViewModels;

namespace Sanduq.App.Views;

public partial class MainWindow : Window
{
    public MainWindow()
    {
        InitializeComponent();
        Opened += OnOpened;
    }

    // Обработчик UI-события — единственное допустимое место для async void (CLAUDE.md).
    private async void OnOpened(object? sender, EventArgs e)
    {
        if (DataContext is MainWindowViewModel vm) await vm.StartAsync();
    }
}
