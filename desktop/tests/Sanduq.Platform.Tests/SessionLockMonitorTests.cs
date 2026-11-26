using Microsoft.Win32;
using Sanduq.Platform.SessionLock;
using Tmds.DBus.Protocol;
using static Sanduq.Platform.SessionLock.LinuxSessionLockMonitor;

namespace Sanduq.Platform.Tests;

public class SessionLockMonitorTests
{
    private static readonly TimeSpan SignalTimeout = TimeSpan.FromSeconds(5);

    // ---- классификация: чистые функции, на всех ОС ----

    [Theory]
    [InlineData(Login1Session, "Lock", null, true)]
    [InlineData(Login1Session, "Unlock", null, false)]
    [InlineData(Login1Manager, "PrepareForSleep", true, true)]
    [InlineData(Login1Manager, "PrepareForSleep", false, false)]           // пробуждение
    [InlineData(PropertiesInterface, "PropertiesChanged", true, true)]     // LockedHint = true
    [InlineData(PropertiesInterface, "PropertiesChanged", false, false)]
    [InlineData(PropertiesInterface, "PropertiesChanged", null, false)]    // другие свойства
    [InlineData(FreedesktopScreenSaver, "ActiveChanged", true, true)]
    [InlineData(FreedesktopScreenSaver, "ActiveChanged", false, false)]
    [InlineData(GnomeScreenSaver, "ActiveChanged", true, true)]
    [InlineData(GnomeScreenSaver, "WakeUpScreen", null, false)]
    [InlineData("org.example.Other", "ActiveChanged", true, false)]
    public void Linux_signal_classification(string @interface, string member, bool? value, bool expected) =>
        Assert.Equal(expected, ShouldLock(new DBusSignal(@interface, member, value)));

    [Theory]
    [InlineData(SessionSwitchReason.SessionLock, true)]
    [InlineData(SessionSwitchReason.SessionLogoff, true)]
    [InlineData(SessionSwitchReason.ConsoleDisconnect, true)]
    [InlineData(SessionSwitchReason.RemoteDisconnect, true)]
    [InlineData(SessionSwitchReason.SessionUnlock, false)]
    [InlineData(SessionSwitchReason.SessionLogon, false)]
    [InlineData(SessionSwitchReason.ConsoleConnect, false)]
    [InlineData(SessionSwitchReason.RemoteConnect, false)]
    [InlineData(SessionSwitchReason.SessionRemoteControl, false)]
    public void Windows_session_switch_classification(SessionSwitchReason reason, bool expected) =>
        Assert.Equal(expected, WindowsSessionLockMonitor.ShouldLock(reason));

    [Theory]
    [InlineData(PowerModes.Suspend, true)]
    [InlineData(PowerModes.Resume, false)]
    [InlineData(PowerModes.StatusChange, false)]
    public void Windows_power_mode_classification(PowerModes mode, bool expected) =>
        Assert.Equal(expected, WindowsSessionLockMonitor.ShouldLock(mode));

    [Theory]
    [InlineData("com.apple.screenIsLocked", true)]
    [InlineData("NSWorkspaceWillSleepNotification", true)]
    [InlineData("NSWorkspaceSessionDidResignActiveNotification", true)]
    [InlineData("com.apple.screenIsUnlocked", false)]
    [InlineData("NSWorkspaceDidWakeNotification", false)]
    [InlineData(null, false)]
    public void MacOS_notification_classification(string? name, bool expected) =>
        Assert.Equal(expected, MacSessionLockMonitor.ShouldLock(name));

    // ---- Linux: разбор настоящих сообщений D-Bus (адресные сигналы самому себе) ----

    [SkippableFact]
    public async Task Linux_reads_bool_and_LockedHint_signals_from_wire()
    {
        await using var bus = await SessionBus.ConnectOrSkipAsync();
        var received = new List<DBusSignal>();
        var gate = new SemaphoreSlim(0);
        void OnSignal(Notification<DBusSignal> n)
        {
            if (!n.HasValue) return;
            lock (received) received.Add(n.Value);
            gate.Release();
        }
        var watches = new List<IDisposable>();
        foreach (var (iface, member) in new[] { (Login1Manager, "PrepareForSleep"), (PropertiesInterface, "PropertiesChanged"), (Login1Session, "Lock") })
            watches.Add(await bus.Receiver.WatchSignalAsync(null, "/org/sanduq/Test", iface, member,
                static (Message m, object? _) => ReadSignal(m), OnSignal, ObserverFlags.None, false, null));

        bus.Send(Login1Manager, "PrepareForSleep", "b", (ref MessageWriter w) => w.WriteBool(true));
        bus.Send(PropertiesInterface, "PropertiesChanged", "sa{sv}as", (ref MessageWriter w) =>
        {
            w.WriteString(Login1Session);
            var dict = w.WriteDictionaryStart();
            w.WriteDictionaryEntryStart();
            w.WriteString("IdleHint");
            w.WriteVariantBool(false);
            w.WriteDictionaryEntryStart();
            w.WriteString("LockedHint");
            w.WriteVariantBool(true);
            w.WriteDictionaryEnd(dict);
            w.WriteArray(Array.Empty<string>());
        });
        bus.Send(PropertiesInterface, "PropertiesChanged", "sa{sv}as", (ref MessageWriter w) =>
        {
            w.WriteString("org.example.Other");   // LockedHint чужого интерфейса не считается
            var dict = w.WriteDictionaryStart();
            w.WriteDictionaryEntryStart();
            w.WriteString("LockedHint");
            w.WriteVariantBool(true);
            w.WriteDictionaryEnd(dict);
            w.WriteArray(Array.Empty<string>());
        });
        bus.Send(Login1Session, "Lock", null, null);

        for (int i = 0; i < 4; i++) Assert.True(await gate.WaitAsync(SignalTimeout), "signal not delivered");
        lock (received)
        {
            Assert.Equal(new DBusSignal(Login1Manager, "PrepareForSleep", true), received[0]);
            Assert.Equal(new DBusSignal(PropertiesInterface, "PropertiesChanged", true), received[1]);
            Assert.Equal(new DBusSignal(PropertiesInterface, "PropertiesChanged", null), received[2]);
            Assert.Equal(new DBusSignal(Login1Session, "Lock", null), received[3]);
        }
        foreach (var w in watches) w.Dispose();
    }

    /// <summary>Фильтр по well-known имени отправителя (так подписка на logind защищена от подделки).</summary>
    [SkippableFact]
    public async Task Linux_signal_watch_matches_well_known_sender_name()
    {
        await using var bus = await SessionBus.ConnectOrSkipAsync();
        var name = "org.sanduq.Test.N" + Guid.NewGuid().ToString("N");
        await bus.Sender.RequestNameAsync(name);
        var got = new TaskCompletionSource<string>(TaskCreationOptions.RunContinuationsAsynchronously);
        using var watch = await bus.Receiver.WatchSignalAsync(name, "/org/sanduq/Test", Login1Manager, "PrepareForSleep",
            static (Message m, object? _) => m.SenderAsString ?? "",
            (Notification<string> n) => { if (n.HasValue) got.TrySetResult(n.Value); },
            ObserverFlags.None, false, null);

        bus.Send(Login1Manager, "PrepareForSleep", "b", (ref MessageWriter w) => w.WriteBool(true));

        Assert.Equal(bus.Sender.UniqueName, await got.Task.WaitAsync(SignalTimeout));
    }

    // ---- Linux: настоящая подписка ----

    [SkippableFact]
    public async Task Linux_monitor_subscribes_and_raises_Locked_on_screensaver_signal()
    {
        Skip.IfNot(OperatingSystem.IsLinux(), "Linux only");
        using var created = await LinuxSessionLockMonitor.TryCreateAsync();
        Skip.If(created is null, "no logind and no screensaver service on D-Bus");
        var monitor = created!;
        Assert.True(monitor.IsSupported);
        Assert.True(monitor.HasLogind || monitor.HasScreenSaver);
        if (monitor.SessionPath is not null) Assert.StartsWith("/org/freedesktop/login1/session/", monitor.SessionPath);
        Skip.If(monitor.SessionBusUniqueName is null, "no session bus");

        await using var bus = await SessionBus.ConnectOrSkipAsync();
        int locked = 0;
        var got = new SemaphoreSlim(0);
        monitor.Locked += (_, _) => { Interlocked.Increment(ref locked); got.Release(); };

        // Адресные сигналы — только монитору, другие приложения сессии их не видят.
        bus.Send(FreedesktopScreenSaver, "ActiveChanged", "b", (ref MessageWriter w) => w.WriteBool(false), monitor.SessionBusUniqueName);
        bus.Send(GnomeScreenSaver, "ActiveChanged", "b", (ref MessageWriter w) => w.WriteBool(true), monitor.SessionBusUniqueName);
        Assert.True(await got.WaitAsync(SignalTimeout), "Locked not raised");
        bus.Send(FreedesktopScreenSaver, "ActiveChanged", "b", (ref MessageWriter w) => w.WriteBool(true), monitor.SessionBusUniqueName);
        Assert.True(await got.WaitAsync(SignalTimeout), "Locked not raised");
        Assert.Equal(2, Volatile.Read(ref locked));   // ActiveChanged(false) не блокирует

        monitor.Dispose();
        monitor.Dispose();   // повторно — без ошибок
    }

    [SkippableFact]
    public async Task Linux_monitor_without_buses_is_null_not_exception()
    {
        Skip.IfNot(OperatingSystem.IsLinux(), "Linux only");
        var missing = "unix:path=" + Path.Combine(Path.GetTempPath(), "sanduq-no-bus-" + Guid.NewGuid().ToString("N"));
        Assert.Null(await LinuxSessionLockMonitor.TryCreateAsync(missing, missing));
        Assert.Null(await LinuxSessionLockMonitor.TryCreateAsync(null, null));
    }

    [Fact]
    public void Linux_monitor_ignores_signals_after_dispose()
    {
        // Только управляемая логика (OnSignal не трогает шину) — проверяется на любой ОС.
        var monitor = (LinuxSessionLockMonitor?)Activator.CreateInstance(typeof(LinuxSessionLockMonitor), nonPublic: true)!;
        int locked = 0;
        monitor.Locked += (_, _) => locked++;
        monitor.OnSignal(new DBusSignal(Login1Session, "Lock", null));
        monitor.OnSignal(new DBusSignal(Login1Manager, "PrepareForSleep", false));
        Assert.Equal(1, locked);
        monitor.Dispose();
        monitor.OnSignal(new DBusSignal(Login1Session, "Lock", null));
        Assert.Equal(1, locked);
    }

    // ---- Windows / macOS: только на своей ОС ----

    [SkippableFact]
    public void Windows_monitor_subscribes_and_unsubscribes()
    {
        Skip.IfNot(OperatingSystem.IsWindows(), "Windows only");
        var monitor = new WindowsSessionLockMonitor();
        monitor.Locked += (_, _) => { };
        Assert.True(monitor.IsSupported);
        monitor.Dispose();
        monitor.Dispose();
    }

    [SkippableFact]
    public void MacOS_monitor_registers_observers_and_filters_names()
    {
        Skip.IfNot(OperatingSystem.IsMacOS(), "macOS only");
        using var monitor = MacSessionLockMonitor.TryCreate();
        Assert.NotNull(monitor);
        Assert.True(monitor.IsSupported);
        int locked = 0;
        monitor.Locked += (_, _) => locked++;
        monitor.OnNotificationName("com.apple.screenIsLocked");
        monitor.OnNotificationName("com.apple.screenIsUnlocked");
        Assert.Equal(1, locked);

        using var second = MacSessionLockMonitor.TryCreate();   // класс-наблюдатель регистрируется один раз
        Assert.NotNull(second);
    }

    [Fact]
    public void PlatformServices_picks_session_lock_monitor_for_current_os()
    {
        using var tmp = new TempDir();
        var env = new Dictionary<string, string>
        {
            ["HOME"] = tmp.Path,
            ["XDG_DATA_HOME"] = tmp.Combine("xdg-data"),
            ["XDG_CONFIG_HOME"] = tmp.Combine("xdg-config"),
            ["LOCALAPPDATA"] = tmp.Combine("Local"),
            ["APPDATA"] = tmp.Combine("Roaming"),
        };
        using var services = PlatformServices.Create(() => null, name => env.GetValueOrDefault(name));

        if (OperatingSystem.IsWindows()) Assert.IsType<WindowsSessionLockMonitor>(services.SessionLockMonitor);
        if (OperatingSystem.IsMacOS()) Assert.IsType<MacSessionLockMonitor>(services.SessionLockMonitor);
        if (OperatingSystem.IsLinux())
            Assert.True(services.SessionLockMonitor is LinuxSessionLockMonitor or UnsupportedSessionLockMonitor);
        // Нет поддержки — честно false, без исключений.
        Assert.Equal(services.SessionLockMonitor is not UnsupportedSessionLockMonitor, services.SessionLockMonitor.IsSupported);
    }

    /// <summary>Два соединения с сессионной шиной: отправитель и получатель адресных сигналов.</summary>
    private sealed class SessionBus : IAsyncDisposable
    {
        public required DBusConnection Sender { get; init; }
        public required DBusConnection Receiver { get; init; }

        public delegate void WriteBody(ref MessageWriter writer);

        public static async Task<SessionBus> ConnectOrSkipAsync()
        {
            Skip.IfNot(OperatingSystem.IsLinux(), "Linux only");
            var address = DBusAddress.Session;
            Skip.If(string.IsNullOrEmpty(address), "no D-Bus session bus");
            var sender = new DBusConnection(address);
            var receiver = new DBusConnection(address);
            try
            {
                await sender.ConnectAsync();
                await receiver.ConnectAsync();
            }
            catch (Exception e) when (e is DBusExceptionBase or IOException or System.Net.Sockets.SocketException)
            {
                sender.Dispose();
                receiver.Dispose();
                throw new SkipException("D-Bus session bus unavailable: " + e.GetType().Name);
            }
            return new SessionBus { Sender = sender, Receiver = receiver };
        }

        /// <summary>Сигнал только <paramref name="destination"/> (по умолчанию — <see cref="Receiver"/>).</summary>
        public void Send(string @interface, string member, string? signature, WriteBody? body, string? destination = null)
        {
            var writer = Sender.GetMessageWriter();
            try
            {
                writer.WriteSignalHeader(destination ?? Receiver.UniqueName, "/org/sanduq/Test", @interface, member, signature);
                body?.Invoke(ref writer);
                Assert.True(Sender.TrySendMessage(writer.CreateMessage()));
            }
            finally { writer.Dispose(); }
        }

        public ValueTask DisposeAsync()
        {
            Sender.Dispose();
            Receiver.Dispose();
            return ValueTask.CompletedTask;
        }
    }
}
