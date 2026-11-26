using System.Reflection;

namespace Sanduq.App.Tests;

/// <summary>
/// Avalonia.FreeDesktop (X11/D-Bus на Linux) и Sanduq.Platform (Secret Service) используют одну сборку
/// Tmds.DBus.Protocol на процесс. Если её поднять до несовместимой версии (0.9x), приложение падает при старте
/// на Linux с TypeLoadException, а headless-тесты этого не видят (FreeDesktop в них не грузится).
/// </summary>
public sealed class DependencyGuardTests
{
    private const string DBusAssembly = "Tmds.DBus.Protocol";

    private static Version ReferencedBy(string assemblyName) =>
        Assembly.Load(assemblyName).GetReferencedAssemblies().Single(n => n.Name == DBusAssembly).Version!;

    [Fact]
    public void TmdsDBusProtocol_MatchesAvaloniaFreeDesktopDependency()
    {
        var loaded = Assembly.Load(DBusAssembly).GetName().Version!;
        Assert.Equal(ReferencedBy("Avalonia.FreeDesktop"), loaded);
        Assert.Equal(ReferencedBy("Sanduq.Platform"), loaded);
    }

    [Fact]
    public void AvaloniaFreeDesktop_CanResolveTheDBusTypesItUses()
    {
        // Тип, на котором падал X11DBusImeHelper при 0.95.2.
        Assert.NotNull(Type.GetType($"Tmds.DBus.Protocol.Connection, {DBusAssembly}", throwOnError: false));
        var types = Assembly.Load("Avalonia.FreeDesktop").GetTypes();   // ReflectionTypeLoadException при несовпадении
        Assert.NotEmpty(types);
    }
}
