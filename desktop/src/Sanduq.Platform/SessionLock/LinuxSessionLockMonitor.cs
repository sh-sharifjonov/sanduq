using System.Runtime.Versioning;
using Tmds.DBus.Protocol;

namespace Sanduq.Platform.SessionLock;

/// <summary>
/// Linux: сигналы D-Bus (<c>Tmds.DBus.Protocol</c> 0.21.x — версия, с которой собрана Avalonia.FreeDesktop) — ARCHITECTURE.md §2.2.
/// <list type="bullet">
/// <item>системная шина, <c>org.freedesktop.login1</c>: <c>Session.Lock</c> своей сессии,
///   <c>Session</c> <c>PropertiesChanged(LockedHint = true)</c> (так блокировку сообщает GNOME Shell),
///   <c>Manager.PrepareForSleep(true)</c>;</item>
/// <item>сессионная шина: <c>org.freedesktop.ScreenSaver.ActiveChanged(true)</c> (KDE, XFCE и др.) и
///   <c>org.gnome.ScreenSaver.ActiveChanged(true)</c> (GNOME).</item>
/// </list>
/// Нет ни logind, ни службы хранителя экрана → <see cref="TryCreateAsync"/> возвращает <c>null</c>
/// (вызывающий подставляет <see cref="UnsupportedSessionLockMonitor"/>), исключений нет.
/// <see cref="Locked"/> приходит из потока D-Bus — подписчик сам переходит в UI-поток.
/// </summary>
[SupportedOSPlatform("linux")]
public sealed class LinuxSessionLockMonitor : ISessionLockMonitor, IDisposable
{
    internal const string Login1Bus = "org.freedesktop.login1";
    internal const string Login1Path = "/org/freedesktop/login1";
    internal const string Login1Manager = "org.freedesktop.login1.Manager";
    internal const string Login1Session = "org.freedesktop.login1.Session";
    internal const string PropertiesInterface = "org.freedesktop.DBus.Properties";
    internal const string FreedesktopScreenSaver = "org.freedesktop.ScreenSaver";
    internal const string GnomeScreenSaver = "org.gnome.ScreenSaver";

    private readonly List<IDisposable> _resources = [];
    private int _disposed;

    private LinuxSessionLockMonitor() { }

    public event EventHandler? Locked;

    public bool IsSupported => true;

    /// <summary>Подписан на сигналы logind (сон; блокировка — если найдена своя сессия).</summary>
    internal bool HasLogind { get; private set; }

    /// <summary>Путь своей сессии logind или <c>null</c> (процесс вне сессии).</summary>
    internal string? SessionPath { get; private set; }

    /// <summary>На сессионной шине есть служба хранителя экрана (freedesktop или GNOME).</summary>
    internal bool HasScreenSaver { get; private set; }

    /// <summary>Уникальное имя соединения с сессионной шиной (тесты шлют сюда адресный сигнал).</summary>
    internal string? SessionBusUniqueName { get; private set; }

    /// <summary>
    /// Подключиться к шинам и подписаться на сигналы. <c>null</c> — ни logind, ни хранителя экрана нет
    /// (или шины недоступны за <paramref name="timeout"/>). Адреса по умолчанию — из окружения.
    /// </summary>
    public static Task<LinuxSessionLockMonitor?> TryCreateAsync(TimeSpan? timeout = null) =>
        TryCreateAsync(Address.System, Address.Session, timeout);

    internal static Task<LinuxSessionLockMonitor?> TryCreateAsync(string? systemAddress, string? sessionAddress,
        TimeSpan? timeout = null)
        // В пуле потоков: соединения не захватывают SynchronizationContext вызывающего (UI-поток, xunit).
        => Task.Run(() => CreateCoreAsync(systemAddress, sessionAddress, timeout ?? TimeSpan.FromSeconds(5)));

    private static async Task<LinuxSessionLockMonitor?> CreateCoreAsync(string? systemAddress, string? sessionAddress,
        TimeSpan timeout)
    {
        var monitor = new LinuxSessionLockMonitor();
        await Task.WhenAll(
            WithTimeout(monitor.TrySubscribeLogindAsync(systemAddress), timeout),
            WithTimeout(monitor.TrySubscribeScreenSaverAsync(sessionAddress), timeout)).ConfigureAwait(false);
        if (monitor.HasLogind || monitor.HasScreenSaver) return monitor;
        monitor.Dispose();
        return null;
    }

    private static async Task WithTimeout(Task task, TimeSpan timeout)
    {
        var finished = await Task.WhenAny(task, Task.Delay(timeout)).ConfigureAwait(false);
        if (finished != task) _ = task.ContinueWith(t => _ = t.Exception, TaskScheduler.Default);
    }

    private async Task TrySubscribeLogindAsync(string? address)
    {
        var connection = await TryConnectAsync(address).ConfigureAwait(false);
        if (connection is null) return;
        try
        {
            var services = await connection.ListServicesAsync().ConfigureAwait(false);
            if (!services.Contains(Login1Bus))
            {
                var activatable = await connection.ListActivatableServicesAsync().ConfigureAwait(false);
                if (!activatable.Contains(Login1Bus)) { connection.Dispose(); return; }
            }

            var sleep = await Watch(connection, Login1Bus, Login1Path, Login1Manager, "PrepareForSleep").ConfigureAwait(false);
            var session = await TryFindOwnSessionAsync(connection).ConfigureAwait(false);
            IDisposable? lockWatch = null, hintWatch = null;
            if (session is not null)
            {
                lockWatch = await Watch(connection, Login1Bus, session, Login1Session, "Lock").ConfigureAwait(false);
                hintWatch = await Watch(connection, Login1Bus, session, PropertiesInterface, "PropertiesChanged").ConfigureAwait(false);
            }
            if (!Track(connection, sleep, lockWatch, hintWatch)) return;
            SessionPath = session;
            HasLogind = true;
        }
        catch (Exception e) when (IsDBusFailure(e))
        {
            connection.Dispose();
        }
    }

    private async Task TrySubscribeScreenSaverAsync(string? address)
    {
        var connection = await TryConnectAsync(address).ConfigureAwait(false);
        if (connection is null) return;
        try
        {
            var services = await connection.ListServicesAsync().ConfigureAwait(false);
            var activatable = await connection.ListActivatableServicesAsync().ConfigureAwait(false);
            bool present = services.Concat(activatable).Any(s => s is FreedesktopScreenSaver or GnomeScreenSaver);
            // Путь у разных реализаций разный (/ScreenSaver, /org/freedesktop/ScreenSaver, /org/gnome/ScreenSaver) —
            // фильтр только по интерфейсу и имени сигнала.
            var freedesktop = await Watch(connection, null, null, FreedesktopScreenSaver, "ActiveChanged").ConfigureAwait(false);
            var gnome = await Watch(connection, null, null, GnomeScreenSaver, "ActiveChanged").ConfigureAwait(false);
            if (!Track(connection, freedesktop, gnome)) return;
            SessionBusUniqueName = connection.UniqueName;
            HasScreenSaver = present;
        }
        catch (Exception e) when (IsDBusFailure(e))
        {
            connection.Dispose();
        }
    }

    /// <summary>Сессия logind этого процесса: <c>GetSessionByPID</c>, иначе <c>GetSession("auto")</c>.</summary>
    private static async Task<string?> TryFindOwnSessionAsync(Connection connection)
    {
        try
        {
            var byPid = Method(connection, "GetSessionByPID", "u", (ref MessageWriter w) => w.WriteUInt32((uint)Environment.ProcessId));
            return await connection.CallMethodAsync(byPid,
                static (Message m, object? _) => m.GetBodyReader().ReadObjectPathAsString()).ConfigureAwait(false);
        }
        catch (DBusException) { }
        try
        {
            var auto = Method(connection, "GetSession", "s", static (ref MessageWriter w) => w.WriteString("auto"));
            return await connection.CallMethodAsync(auto,
                static (Message m, object? _) => m.GetBodyReader().ReadObjectPathAsString()).ConfigureAwait(false);
        }
        catch (DBusException) { return null; }
    }

    private delegate void WriteBody(ref MessageWriter writer);

    private static MessageBuffer Method(Connection connection, string member, string signature, WriteBody body)
    {
        var writer = connection.GetMessageWriter();
        try
        {
            writer.WriteMethodCallHeader(Login1Bus, Login1Path, Login1Manager, member, signature);
            body(ref writer);
            return writer.CreateMessage();
        }
        finally { writer.Dispose(); }
    }

    private ValueTask<IDisposable> Watch(Connection connection, string? sender, string? path, string @interface,
        string member)
    {
        var rule = new MatchRule
        {
            Type = MessageType.Signal,
            Sender = sender,
            Path = path,
            Interface = @interface,
            Member = member,
        };
        return connection.AddMatchAsync(rule,
            static (Message m, object? _) => ReadSignal(m),
            static (Exception? e, DBusSignal signal, object? _, object? state) =>
            {
                // e != null — соединение закрыто: монитор просто перестаёт получать сигналы.
                if (e is null) ((LinuxSessionLockMonitor)state!).OnSignal(signal);
            },
            readerState: null, handlerState: this, emitOnCapturedContext: false, ObserverFlags.None);
    }

    private static async Task<Connection?> TryConnectAsync(string? address)
    {
        if (string.IsNullOrEmpty(address)) return null;
        var connection = new Connection(address);
        try
        {
            await connection.ConnectAsync().ConfigureAwait(false);
            return connection;
        }
        catch (Exception e) when (IsDBusFailure(e))
        {
            connection.Dispose();
            return null;
        }
    }

    /// <summary>Запомнить ресурсы для <see cref="Dispose"/>; <c>false</c> — монитор уже закрыт (всё освобождено).</summary>
    private bool Track(Connection connection, params IDisposable?[] watches)
    {
        lock (_resources)
        {
            if (_disposed == 0)
            {
                _resources.AddRange(watches.OfType<IDisposable>());
                _resources.Add(connection);
                return true;
            }
        }
        foreach (var w in watches) w?.Dispose();
        connection.Dispose();
        return false;
    }

    private static bool IsDBusFailure(Exception e) =>
        e is DBusException or ConnectException or DisconnectedException or IOException or System.Net.Sockets.SocketException or ObjectDisposedException;

    // ---- разбор сигналов (тестируется без шины) ----

    /// <summary>Разобранный сигнал: интерфейс, имя и булев аргумент (если он есть и важен).</summary>
    internal readonly record struct DBusSignal(string Interface, string Member, bool? Value);

    /// <summary>
    /// Прочитать сигнал. <c>PrepareForSleep(b)</c> / <c>ActiveChanged(b)</c> — аргумент;
    /// <c>PropertiesChanged(s a{sv} as)</c> — значение <c>LockedHint</c>, если меняется свойство сессии logind.
    /// </summary>
    internal static DBusSignal ReadSignal(Message message)
    {
        string @interface = message.InterfaceAsString ?? "";
        string member = message.MemberAsString ?? "";
        string signature = message.SignatureAsString ?? "";
        var reader = message.GetBodyReader();
        bool? value = null;
        if (signature == "b")
        {
            value = reader.ReadBool();
        }
        else if (@interface == PropertiesInterface && member == "PropertiesChanged" && signature.StartsWith("sa{sv}", StringComparison.Ordinal))
        {
            var changedInterface = reader.ReadString();
            var changed = reader.ReadDictionaryOfStringToVariantValue();
            if (changedInterface == Login1Session && changed.TryGetValue("LockedHint", out var hint) && hint.Type == VariantValueType.Bool)
                value = hint.GetBool();
        }
        return new DBusSignal(@interface, member, value);
    }

    /// <summary>Ведёт ли сигнал к блокировке хранилища. Пробуждение / снятие блокировки — нет.</summary>
    internal static bool ShouldLock(DBusSignal signal) => signal switch
    {
        { Interface: Login1Session, Member: "Lock" } => true,
        { Interface: Login1Manager, Member: "PrepareForSleep", Value: true } => true,
        { Interface: PropertiesInterface, Member: "PropertiesChanged", Value: true } => true,
        { Interface: FreedesktopScreenSaver or GnomeScreenSaver, Member: "ActiveChanged", Value: true } => true,
        _ => false,
    };

    internal void OnSignal(DBusSignal signal)
    {
        if (Volatile.Read(ref _disposed) != 0 || !ShouldLock(signal)) return;
        Locked?.Invoke(this, EventArgs.Empty);
    }

    public void Dispose()
    {
        IDisposable[] resources;
        lock (_resources)
        {
            if (Interlocked.Exchange(ref _disposed, 1) != 0) return;
            resources = [.. _resources];
            _resources.Clear();
        }
        foreach (var r in resources) r.Dispose();
    }
}
