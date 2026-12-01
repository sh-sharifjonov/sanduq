using Microsoft.Extensions.DependencyInjection;
using Sanduq.App.Services;
using Sanduq.Core;
using Sanduq.Core.Crypto;
using Sanduq.Platform;
using Sanduq.Sync;

namespace Sanduq.App.Tests;

internal sealed class TempDir : IDisposable
{
    public string Path { get; } = System.IO.Path.Combine(System.IO.Path.GetTempPath(), "sanduq-app-" + Guid.NewGuid().ToString("N"));

    public TempDir() => Directory.CreateDirectory(Path);

    public void Dispose()
    {
        try { Directory.Delete(Path, recursive: true); } catch (IOException) { }
    }
}

/// <summary>Контейнер приложения без платформы: временный каталог данных, быстрый Argon2id.</summary>
internal sealed class TestApp : IDisposable
{
    public static readonly KdfParams FastKdf = new(KdfParams.MinOps, KdfParams.MinMem);

    // Тестовые пароли (не секреты). В выводе тестов не печатаются.
    public const string GoodPassword = "correct horse battery staple";

    private readonly TempDir _dir = new();
    private readonly ServiceProvider _provider;

    public TestApp(Func<IServiceProvider, IVaultFactory>? factory = null, Action<IServiceCollection>? configure = null)
    {
        Store = new FileLocalVaultStore(_dir.Path);
        Paths = new TestPaths(System.IO.Path.Combine(_dir.Path, "data"), System.IO.Path.Combine(_dir.Path, "config"));
        var services = new ServiceCollection();
        services.AddSingleton(new AppOptions { Kdf = FastKdf });
        services.AddSanduqApp();
        services.AddSingleton<ILocalVaultStore>(Store);
        if (factory is not null) services.AddSingleton(factory);
        services.AddSingleton<IAppPaths>(Paths);
        services.AddSingleton(new PrivateFileSystem(useUnixModes: false));
        services.AddSingleton<ISecretStore>(Secrets);
        // Синхронизация без сети и без настоящего времени (SyncServiceTests); configure может заменить.
        services.AddSingleton<TimeProvider>(Time);
        services.AddSingleton<IUiDispatcher>(InlineUiDispatcher.Instance);
        services.AddSingleton<IGoogleAccount>(Account);
        services.AddSingleton<IUrlLauncher>(Urls);   // тесты не открывают браузер
        configure?.Invoke(services);
        _provider = services.BuildServiceProvider();
    }

    public FileLocalVaultStore Store { get; }
    public TestPaths Paths { get; }
    public InMemorySecretStore Secrets { get; } = new();
    public Microsoft.Extensions.Time.Testing.FakeTimeProvider Time { get; } = new(DateTimeOffset.Parse("2026-11-27T09:00:00Z"));
    public FakeGoogleAccount Account { get; } = new();
    public RecordingUrlLauncher Urls { get; } = new();
    public IServiceProvider Services => _provider;
    public INavigationService Navigation => _provider.GetRequiredService<INavigationService>();
    public IVaultSession Session => _provider.GetRequiredService<IVaultSession>();

    public T Get<T>() where T : notnull => _provider.GetRequiredService<T>();

    /// <summary>Показать экран, как это сделала бы навигация.</summary>
    public T Show<T>() where T : ViewModels.ViewModelBase => Navigation.NavigateTo<T>();

    /// <summary>Записать хранилище с паролем <paramref name="password"/> (быстрый KDF).</summary>
    public async Task SeedVaultAsync(string password = GoodPassword)
    {
        using var vault = Vault.Create(password, FastKdf);
        await Store.WriteVaultAsync(vault.Save(), CancellationToken.None);
    }

    public void Dispose()
    {
        _provider.Dispose();
        _dir.Dispose();
    }
}

/// <summary>Фабрика, которая держит «Argon2» до <see cref="Release"/> — проверка повторного клика.</summary>
internal sealed class GatedVaultFactory(IVaultFactory inner) : IVaultFactory
{
    private readonly ManualResetEventSlim _release = new(false);
    private readonly SemaphoreSlim _entered = new(0);
    private int _calls;

    public int Calls => Volatile.Read(ref _calls);

    public Task WaitEnteredAsync() => _entered.WaitAsync(TimeSpan.FromSeconds(10));

    public void Release() => _release.Set();

    public Vault Create(string masterPassword) => Gate(() => inner.Create(masterPassword));

    public Vault Open(string json, string masterPassword) => Gate(() => inner.Open(json, masterPassword));

    private Vault Gate(Func<Vault> work)
    {
        Interlocked.Increment(ref _calls);
        _entered.Release();
        if (!_release.Wait(TimeSpan.FromSeconds(10))) throw new TimeoutException("Gate was not released.");
        return work();
    }
}

internal sealed record TestPaths(string DataDir, string ConfigDir) : IAppPaths;

/// <summary><see cref="ISecretStore"/> в памяти (копии значений, как у настоящих хранилищ).</summary>
internal sealed class InMemorySecretStore(bool isOsBacked = true) : ISecretStore
{
    private readonly Dictionary<string, byte[]> _items = new(StringComparer.Ordinal);

    public bool IsOsBacked => isOsBacked;
    public IReadOnlyCollection<string> Keys { get { lock (_items) return _items.Keys.ToList(); } }

    public Task SetAsync(string key, byte[] secret)
    {
        lock (_items) _items[key] = secret.ToArray();
        return Task.CompletedTask;
    }

    public Task<byte[]?> GetAsync(string key)
    {
        lock (_items) return Task.FromResult(_items.TryGetValue(key, out var v) ? v.ToArray() : null);
    }

    public Task DeleteAsync(string key)
    {
        lock (_items) _items.Remove(key);
        return Task.CompletedTask;
    }
}

/// <summary>Монитор блокировки сессии, который тест «блокирует» сам (в т.ч. из чужого потока).</summary>
internal sealed class FakeSessionLockMonitor(bool supported = true) : ISessionLockMonitor
{
    public event EventHandler? Locked;
    public bool IsSupported => supported;
    public void RaiseLocked() => Locked?.Invoke(this, EventArgs.Empty);
}

/// <summary>UI-поток в тестах: действия копятся и выполняются в <see cref="RunAll"/>.</summary>
internal sealed class QueueDispatcher : IUiDispatcher
{
    private readonly Queue<Action> _queue = new();

    public int Pending { get { lock (_queue) return _queue.Count; } }

    public void Post(Action action)
    {
        lock (_queue) _queue.Enqueue(action);
    }

    public void RunAll()
    {
        while (true)
        {
            Action next;
            lock (_queue)
            {
                if (_queue.Count == 0) return;
                next = _queue.Dequeue();
            }
            next();
        }
    }
}

/// <summary><see cref="IUrlLauncher"/> без ОС: запоминает адреса, браузер не открывает.</summary>
internal sealed class RecordingUrlLauncher : IUrlLauncher
{
    public List<string> Opened { get; } = [];
    public Task<bool> OpenAsync(string url) { Opened.Add(url); return Task.FromResult(true); }
}
