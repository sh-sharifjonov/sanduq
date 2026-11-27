using Avalonia;
using Microsoft.Extensions.Hosting;
using Sanduq.App.Services;

namespace Sanduq.App;

internal static class Program
{
    [STAThread]
    public static int Main(string[] args)
    {
        using var host = AppServices.BuildHost(args);
        host.Start();
        try
        {
            return BuildAvaloniaApp()
                .AfterSetup(b => ((App)b.Instance!).Services = host.Services)
                .StartWithClassicDesktopLifetime(args);
        }
        finally
        {
            host.StopAsync().GetAwaiter().GetResult();
        }
    }

    /// <summary>Используется и дизайнером Avalonia.</summary>
    public static AppBuilder BuildAvaloniaApp() =>
        AppBuilder.Configure<App>().UsePlatformDetect();   // без LogToTrace: в логах не должно быть ничего из UI
}
