using System.Runtime.Versioning;
using System.Security.Cryptography;
using Tmds.DBus.Protocol;

namespace Sanduq.Platform.Secrets;

/// <summary>
/// Linux: freedesktop Secret Service API по D-Bus (GNOME Keyring, KWallet, KeePassXC) через
/// <c>Tmds.DBus.Protocol</c>. Элемент в коллекции по умолчанию с атрибутами
/// <c>application = {Application}</c>, <c>sanduq-key = {key}</c>.
/// Сессия — алгоритм <c>plain</c>: секрет идёт по локальному сокету сессионной шины открытым текстом
/// (как у <c>secret-tool</c> без DH). Алгоритм <c>dh-ietf1024-sha256-aes128-cbc-pkcs7</c> потребовал бы
/// своей реализации DH/AES — запрещено правилом «никакой самодельной криптографии» (CLAUDE.md).
/// Заблокированная связка разблокируется системным диалогом (Prompt).
/// </summary>
[SupportedOSPlatform("linux")]
public sealed class SecretServiceStore : ISecretStore, IDisposable
{
    public const string DefaultApplication = "sanduq";
    private const string BusName = "org.freedesktop.secrets";
    private const string ServicePath = "/org/freedesktop/secrets";
    private const string ServiceInterface = "org.freedesktop.Secret.Service";
    private const string CollectionInterface = "org.freedesktop.Secret.Collection";
    private const string ItemInterface = "org.freedesktop.Secret.Item";
    private const string PromptInterface = "org.freedesktop.Secret.Prompt";
    private const string NoPrompt = "/";

    private readonly Connection _connection;
    private readonly string _session;
    private readonly string _application;
    private readonly SemaphoreSlim _gate = new(1, 1);

    private SecretServiceStore(Connection connection, string session, string application)
    {
        _connection = connection;
        _session = session;
        _application = application;
    }

    public bool IsOsBacked => true;

    /// <summary>
    /// Подключиться к Secret Service. <c>null</c> — сессионной шины или сервиса нет (тогда используется
    /// запасной <see cref="VaultKeySecretStore"/>). <paramref name="application"/> — значение атрибута
    /// <c>application</c> (тесты используют своё, чтобы не трогать настоящие секреты).
    /// </summary>
    public static Task<SecretServiceStore?> TryConnectAsync(string application = DefaultApplication,
        TimeSpan? timeout = null)
    {
        ArgumentException.ThrowIfNullOrEmpty(application);
        // В пуле потоков: соединение не захватывает SynchronizationContext вызывающего (UI-поток,
        // xunit), и синхронное ожидание при старте не приводит к взаимоблокировке.
        return Task.Run(() => TryConnectCoreAsync(application, timeout));
    }

    private static async Task<SecretServiceStore?> TryConnectCoreAsync(string application, TimeSpan? timeout)
    {
        var address = Address.Session;
        if (string.IsNullOrEmpty(address)) return null;

        var connection = new Connection(address);
        try
        {
            var connect = ConnectAndOpenSessionAsync(connection);
            var finished = await Task.WhenAny(connect, Task.Delay(timeout ?? TimeSpan.FromSeconds(5))).ConfigureAwait(false);
            if (finished != connect) { connection.Dispose(); _ = connect.ContinueWith(t => _ = t.Exception, TaskScheduler.Default); return null; }
            var session = await connect.ConfigureAwait(false);
            if (session is null) { connection.Dispose(); return null; }
            return new SecretServiceStore(connection, session, application);
        }
        catch (Exception e) when (e is DBusException or ConnectException or DisconnectedException or ProtocolException
                                       or IOException or System.Net.Sockets.SocketException)
        {
            connection.Dispose();
            return null;
        }
    }

    private static async Task<string?> ConnectAndOpenSessionAsync(Connection connection)
    {
        await connection.ConnectAsync().ConfigureAwait(false);
        var services = await connection.ListServicesAsync().ConfigureAwait(false);
        if (!services.Contains(BusName))
        {
            var activatable = await connection.ListActivatableServicesAsync().ConfigureAwait(false);
            if (!activatable.Contains(BusName)) return null;
        }

        var message = BuildMessage(connection, ServicePath, ServiceInterface, "OpenSession", "sv", static (ref MessageWriter w) =>
        {
            w.WriteString("plain");
            w.WriteVariantString("");
        });
        return await connection.CallMethodAsync(message, static (Message m, object? _) =>
        {
            var reader = m.GetBodyReader();
            reader.ReadVariantValue();
            return reader.ReadObjectPathAsString();
        }).ConfigureAwait(false);
    }

    public async Task SetAsync(string key, byte[] secret)
    {
        SecretKey.Validate(key);
        ArgumentNullException.ThrowIfNull(secret);
        await _gate.WaitAsync().ConfigureAwait(false);
        try
        {
            var collection = await DefaultCollectionAsync().ConfigureAwait(false);
            await UnlockAsync([collection]).ConfigureAwait(false);

            var attributes = Attributes(key);
            var message = Build(collection, CollectionInterface, "CreateItem", "a{sv}(oayays)b", (ref MessageWriter w) =>
            {
                var props = w.WriteDictionaryStart();
                w.WriteDictionaryEntryStart();
                w.WriteString("org.freedesktop.Secret.Item.Label");
                w.WriteVariantString($"Sanduq: {key}");
                w.WriteDictionaryEntryStart();
                w.WriteString("org.freedesktop.Secret.Item.Attributes");
                w.WriteVariant(new Dict<string, string>(attributes).AsVariantValue());
                w.WriteDictionaryEnd(props);
                w.WriteStructureStart();
                w.WriteObjectPath(_session);
                w.WriteArray(Array.Empty<byte>());
                w.WriteArray(secret);
                w.WriteString("application/octet-stream");
                w.WriteBool(true);   // replace: элемент с теми же атрибутами заменяется
            });
            var prompt = await CallAsync(message, static (Message m, object? _) =>
            {
                var reader = m.GetBodyReader();
                reader.ReadObjectPathAsString();
                return reader.ReadObjectPathAsString();
            }).ConfigureAwait(false);
            await RunPromptAsync(prompt).ConfigureAwait(false);
        }
        finally { _gate.Release(); }
    }

    public async Task<byte[]?> GetAsync(string key)
    {
        SecretKey.Validate(key);
        await _gate.WaitAsync().ConfigureAwait(false);
        try
        {
            var (unlocked, locked) = await SearchAsync(key).ConfigureAwait(false);
            if (unlocked.Length == 0 && locked.Length > 0)
            {
                await UnlockAsync(locked).ConfigureAwait(false);
                unlocked = locked;
            }
            if (unlocked.Length == 0) return null;

            var message = Build(unlocked[0], ItemInterface, "GetSecret", "o", (ref MessageWriter w) => w.WriteObjectPath(_session));
            return await CallAsync(message, static (Message m, object? _) =>
            {
                var reader = m.GetBodyReader();
                reader.AlignStruct();
                reader.ReadObjectPath();
                var parameters = reader.ReadArrayOfByte();
                CryptographicOperations.ZeroMemory(parameters);
                var value = reader.ReadArrayOfByte();
                reader.ReadString();
                return value;
            }).ConfigureAwait(false);
        }
        finally { _gate.Release(); }
    }

    public async Task DeleteAsync(string key)
    {
        SecretKey.Validate(key);
        await _gate.WaitAsync().ConfigureAwait(false);
        try
        {
            var (unlocked, locked) = await SearchAsync(key).ConfigureAwait(false);
            if (locked.Length > 0) await UnlockAsync(locked).ConfigureAwait(false);
            foreach (var item in unlocked.Concat(locked))
            {
                var prompt = await CallAsync(Build(item, ItemInterface, "Delete", null, null),
                    static (Message m, object? _) => m.GetBodyReader().ReadObjectPathAsString()).ConfigureAwait(false);
                await RunPromptAsync(prompt).ConfigureAwait(false);
            }
        }
        finally { _gate.Release(); }
    }

    /// <summary>Коллекция по умолчанию есть и не заблокирована (запись не вызовет системный диалог).</summary>
    internal async Task<bool> IsDefaultCollectionUnlockedAsync()
    {
        var collection = await DefaultCollectionAsync().ConfigureAwait(false);
        var message = Build(collection, "org.freedesktop.DBus.Properties", "Get", "ss", static (ref MessageWriter w) =>
        {
            w.WriteString(CollectionInterface);
            w.WriteString("Locked");
        });
        var locked = await CallAsync(message,
            static (Message m, object? _) => m.GetBodyReader().ReadVariantValue().GetBool()).ConfigureAwait(false);
        return !locked;
    }

    public void Dispose() => _connection.Dispose();

    // ---- D-Bus helpers ----

    private Dictionary<string, string> Attributes(string key) => new()
    {
        ["application"] = _application,
        ["sanduq-key"] = key,
    };

    private async Task<(string[] Unlocked, string[] Locked)> SearchAsync(string key)
    {
        var attributes = Attributes(key);
        var message = Build(ServicePath, ServiceInterface, "SearchItems", "a{ss}", (ref MessageWriter w) =>
        {
            var dict = w.WriteDictionaryStart();
            foreach (var (name, value) in attributes)
            {
                w.WriteDictionaryEntryStart();
                w.WriteString(name);
                w.WriteString(value);
            }
            w.WriteDictionaryEnd(dict);
        });
        return await CallAsync(message, static (Message m, object? _) =>
        {
            var reader = m.GetBodyReader();
            var unlocked = reader.ReadArrayOfObjectPath().Select(p => p.ToString()).ToArray();
            var locked = reader.ReadArrayOfObjectPath().Select(p => p.ToString()).ToArray();
            return (unlocked, locked);
        }).ConfigureAwait(false);
    }

    private async Task<string> DefaultCollectionAsync()
    {
        var path = await CallAsync(Build(ServicePath, ServiceInterface, "ReadAlias", "s",
                static (ref MessageWriter w) => w.WriteString("default")),
            static (Message m, object? _) => m.GetBodyReader().ReadObjectPathAsString()).ConfigureAwait(false);
        if (path == NoPrompt) throw new SecretStoreException("Secret Service has no default collection (keyring).");
        return path;
    }

    private async Task UnlockAsync(string[] objects)
    {
        var paths = objects.Select(o => new ObjectPath(o)).ToArray();
        var message = Build(ServicePath, ServiceInterface, "Unlock", "ao", (ref MessageWriter w) => w.WriteArray(paths));
        var prompt = await CallAsync(message, static (Message m, object? _) =>
        {
            var reader = m.GetBodyReader();
            reader.ReadArrayOfObjectPath();
            return reader.ReadObjectPathAsString();
        }).ConfigureAwait(false);
        await RunPromptAsync(prompt).ConfigureAwait(false);
    }

    /// <summary>Показать системный диалог (разблокировка связки) и дождаться сигнала <c>Completed</c>.</summary>
    private async Task RunPromptAsync(string prompt)
    {
        if (prompt == NoPrompt) return;
        var completed = new TaskCompletionSource<bool>(TaskCreationOptions.RunContinuationsAsynchronously);
        var rule = new MatchRule
        {
            Type = MessageType.Signal, Path = prompt, Interface = PromptInterface, Member = "Completed",
        };
        using var watch = await _connection.AddMatchAsync(rule,
            static (Message m, object? _) => m.GetBodyReader().ReadBool(),
            static (Exception? error, bool dismissed, object? _, object? state) =>
            {
                var tcs = (TaskCompletionSource<bool>)state!;
                if (error is null) tcs.TrySetResult(dismissed);
                else if (error is ObjectDisposedException)
                    tcs.TrySetException(new SecretStoreException("Secret Service connection closed during prompt."));
                else tcs.TrySetException(error);
            },
            ObserverFlags.EmitOnConnectionDispose, null, completed, emitOnCapturedContext: false).ConfigureAwait(false);

        // window-id "" — диалог без родительского окна.
        await CallAsync(Build(prompt, PromptInterface, "Prompt", "s", static (ref MessageWriter w) => w.WriteString("")))
            .ConfigureAwait(false);

        if (await completed.Task.ConfigureAwait(false))
            throw new SecretStoreException("Unlocking the keyring was dismissed by the user.");
    }

    private delegate void WriteBody(ref MessageWriter writer);

    private MessageBuffer Build(string path, string @interface, string member, string? signature, WriteBody? body) =>
        BuildMessage(_connection, path, @interface, member, signature, body);

    private static MessageBuffer BuildMessage(Connection connection, string path, string @interface, string member,
        string? signature, WriteBody? body)
    {
        var writer = connection.GetMessageWriter();
        try
        {
            writer.WriteMethodCallHeader(BusName, path, @interface, member, signature);
            body?.Invoke(ref writer);
            return writer.CreateMessage();
        }
        finally { writer.Dispose(); }
    }

    private async Task<T> CallAsync<T>(MessageBuffer message, MessageValueReader<T> reader)
    {
        try { return await _connection.CallMethodAsync(message, reader).ConfigureAwait(false); }
        catch (DBusException e) { throw Wrap(e); }
    }

    private async Task CallAsync(MessageBuffer message)
    {
        try { await _connection.CallMethodAsync(message).ConfigureAwait(false); }
        catch (DBusException e) { throw Wrap(e); }
    }

    private static SecretStoreException Wrap(DBusException e) =>
        new($"Secret Service call failed: {e.ErrorName}.", e);
}
