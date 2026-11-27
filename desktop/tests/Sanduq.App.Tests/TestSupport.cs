using Microsoft.Extensions.DependencyInjection;
using Sanduq.App.Services;
using Sanduq.Core;
using Sanduq.Core.Crypto;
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

    public TestApp(Func<IServiceProvider, IVaultFactory>? factory = null)
    {
        Store = new FileLocalVaultStore(_dir.Path);
        var services = new ServiceCollection();
        services.AddSingleton(new AppOptions { Kdf = FastKdf });
        services.AddSanduqApp();
        services.AddSingleton<ILocalVaultStore>(Store);
        if (factory is not null) services.AddSingleton(factory);
        // Синхронизация без сети и без настоящего времени (SyncServiceTests).
        services.AddSingleton<TimeProvider>(Time);
        services.AddSingleton<IUiDispatcher>(InlineUiDispatcher.Instance);
        services.AddSingleton<IGoogleAccount>(Account);
        _provider = services.BuildServiceProvider();
    }

    public FileLocalVaultStore Store { get; }
    public Microsoft.Extensions.Time.Testing.FakeTimeProvider Time { get; } = new(DateTimeOffset.Parse("2026-11-27T09:00:00Z"));
    public FakeGoogleAccount Account { get; } = new();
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
