using Avalonia;
using Avalonia.Controls.ApplicationLifetimes;
using Avalonia.Markup.Xaml;
using Avalonia.Threading;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Sanduq.App.Services;
using Sanduq.App.ViewModels;
using Sanduq.App.Views;

namespace Sanduq.App;

public sealed class App : Application
{
    /// <summary>Контейнер хоста. Задаёт <see cref="Program"/> (или тест) до инициализации фреймворка.</summary>
    public IServiceProvider? Services { get; set; }

    public override void Initialize() => AvaloniaXamlLoader.Load(this);

    public override void OnFrameworkInitializationCompleted()
    {
        if (Services is not null && ApplicationLifetime is IClassicDesktopStyleApplicationLifetime desktop)
        {
            desktop.MainWindow = CreateMainWindow(Services);
            // SIGTERM / Ctrl+C (выход из сеанса, systemd) перехватывает ConsoleLifetime хоста: он останавливает хост,
            // но не окно. Закрываем и окно — хранилище блокируется при освобождении контейнера.
            Services.GetService<IHostApplicationLifetime>()?.ApplicationStopping.Register(
                () => Dispatcher.UIThread.Post(() => desktop.Shutdown()));
        }
        base.OnFrameworkInitializationCompleted();
    }

    /// <summary>Главное окно; первый экран выбирается после открытия (<see cref="MainWindowViewModel.StartAsync"/>).</summary>
    public static MainWindow CreateMainWindow(IServiceProvider services)
    {
        var window = new MainWindow { DataContext = services.GetRequiredService<MainWindowViewModel>() };
        // SYNC.md: синк при возврате приложения на передний план.
        window.Activated += (_, _) => services.GetService<ISyncService>()?.NotifyWindowActivated();
        return window;
    }
}
