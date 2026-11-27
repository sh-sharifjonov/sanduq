using Sanduq.App.Services;
using Sanduq.Platform;

namespace Sanduq.App.Tests;

public sealed class SettingsServiceTests
{
    private static JsonSettingsService Create(TempDir dir) =>
        new(Path.Combine(dir.Path, JsonSettingsService.FileName), new PrivateFileSystem(useUnixModes: false));

    [Fact]
    public void NoFile_GivesDefaults()
    {
        using var dir = new TempDir();
        var service = Create(dir);

        Assert.Equal(AppSettings.Default, service.Current);
        Assert.Equal(5, service.Current.IdleLockMinutes);
        Assert.Equal(TimeSpan.FromSeconds(30), service.ClipboardClearAfter);
        Assert.Equal(AppTheme.System, service.Current.Theme);
    }

    [Fact]
    public async Task Save_ThenLoadInNewInstance_RoundTrips()
    {
        using var dir = new TempDir();
        var saved = new AppSettings { IdleLockMinutes = 15, ClipboardClearSeconds = 45, Theme = AppTheme.Dark };

        await Create(dir).SaveAsync(saved);
        var loaded = Create(dir).Current;

        Assert.Equal(saved, loaded);
        Assert.Equal(TimeSpan.FromSeconds(45), Create(dir).ClipboardClearAfter);
        // Атомарная запись не оставляет временных файлов.
        Assert.Equal([JsonSettingsService.FileName], Directory.GetFiles(dir.Path).Select(Path.GetFileName));
    }

    [Fact]
    public async Task Save_WritesReadableJsonWithoutSecrets()
    {
        using var dir = new TempDir();
        var service = Create(dir);
        await service.SaveAsync(new AppSettings { Theme = AppTheme.Light });

        var text = await File.ReadAllTextAsync(service.FilePath);
        Assert.Contains("\"theme\": \"light\"", text);
        Assert.Contains("\"idleLockMinutes\": 5", text);
    }

    [Theory]
    [InlineData("{ not json")]
    [InlineData("")]
    [InlineData("null")]
    [InlineData("[1,2,3]")]
    [InlineData("{\"theme\": \"purple\"}")]
    [InlineData("{\"idleLockMinutes\": \"five\"}")]
    public async Task CorruptFile_GivesDefaults(string content)
    {
        using var dir = new TempDir();
        await File.WriteAllTextAsync(Path.Combine(dir.Path, JsonSettingsService.FileName), content);

        Assert.Equal(AppSettings.Default, Create(dir).Current);
    }

    [Fact]
    public async Task OutOfRangeValues_AreClamped()
    {
        using var dir = new TempDir();
        await File.WriteAllTextAsync(Path.Combine(dir.Path, JsonSettingsService.FileName),
            "{\"idleLockMinutes\": 0, \"clipboardClearSeconds\": 100000, \"theme\": \"dark\"}");

        var loaded = Create(dir).Current;

        Assert.Equal(1, loaded.IdleLockMinutes);
        Assert.Equal(300, loaded.ClipboardClearSeconds);
        Assert.Equal(AppTheme.Dark, loaded.Theme);
    }

    [Fact]
    public async Task UnknownFields_AreIgnored()
    {
        using var dir = new TempDir();
        await File.WriteAllTextAsync(Path.Combine(dir.Path, JsonSettingsService.FileName),
            "{\"idleLockMinutes\": 7, \"future\": {\"x\": 1}}");

        Assert.Equal(7, Create(dir).Current.IdleLockMinutes);
    }

    [Fact]
    public async Task Save_NormalizesAndRaisesChanged()
    {
        using var dir = new TempDir();
        var service = Create(dir);
        AppSettings? changed = null;
        service.Changed += (_, s) => changed = s;

        await service.SaveAsync(new AppSettings { IdleLockMinutes = 600 });

        Assert.Equal(60, changed?.IdleLockMinutes);
        Assert.Equal(60, service.Current.IdleLockMinutes);
    }

    [Fact]
    public void Settings_RegisteredAsClipboardSettings()
    {
        using var app = new TestApp();
        Assert.Same(app.Get<ISettingsService>(), app.Get<Sanduq.App.Services.Clipboard.IClipboardClearSettings>());
        Assert.Equal(Path.Combine(app.Paths.ConfigDir, JsonSettingsService.FileName), app.Get<JsonSettingsService>().FilePath);
    }
}
