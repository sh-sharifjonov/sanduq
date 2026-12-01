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
            ApplySavedTheme(Services);
            desktop.MainWindow = CreateMainWindow(Services);
            // SIGTERM / Ctrl+C (выход из сеанса, systemd) перехватывает ConsoleLifetime хоста: он останавливает хост,
            // но не окно. Закрываем и окно — хранилище блокируется при освобождении контейнера.
            Services.GetService<IHostApplicationLifetime>()?.ApplicationStopping.Register(
                () => Dispatcher.UIThread.Post(() => desktop.Shutdown()));
            desktop.Exit += (_, _) => Sanduq.App.Services.Clipboard.ClipboardServices.ClearOnExit(Services);   // наш секрет не переживает процесс
        }
        base.OnFrameworkInitializationCompleted();
    }

    /// <summary>Главное окно; первый экран выбирается после открытия (<see cref="MainWindowViewModel.StartAsync"/>).</summary>
    public static MainWindow CreateMainWindow(IServiceProvider services)
    {
        var window = new MainWindow { DataContext = services.GetRequiredService<MainWindowViewModel>() };
        // Автоблокировка: ввод и фокус окна → таймер бездействия, Ctrl/Cmd+L → блокировка.
        AutoLockWindowBinding.Attach(window, services.GetRequiredService<AutoLockService>(),
            services.GetRequiredService<KeyboardShortcuts>());
        EditorShortcutsBinding.Attach(window, services.GetRequiredService<INavigationService>(),
            services.GetRequiredService<KeyboardShortcuts>());
        (services.GetService<IDialogService>() as AvaloniaDialogService)?.SetOwner(window);
        // SYNC.md: синк при возврате приложения на передний план.
        // Закрытое окно (и контейнер вместе с ним) активацию уже не обрабатывает: она может прийти от закрытия диалога.
        var closed = false;
        window.Closed += (_, _) => closed = true;
        window.Activated += (_, _) =>
        {
            if (!closed) services.GetService<ISyncService>()?.NotifyWindowActivated();
        };
        return window;
    }

    /// <summary>Тема из <c>settings.json</c> до показа окна (UI.md §1).</summary>
    public static void ApplySavedTheme(IServiceProvider services) =>
        services.GetRequiredService<IThemeService>().Apply(services.GetRequiredService<ISettingsService>().Current.Theme);
}
