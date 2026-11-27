using System.Text.Json;
using System.Text.Json.Serialization;
using Sanduq.Platform;

namespace Sanduq.App.Services;

/// <summary>
/// <see cref="ISettingsService"/> на JSON-файле. Запись — через <see cref="PrivateFileSystem.WriteAllBytesAtomic"/>
/// (tmp → rename, <c>0600</c> на Unix). Битый или нечитаемый файл = настройки по умолчанию (файл перезапишется
/// при следующем сохранении). Потокобезопасен.
/// </summary>
public sealed class JsonSettingsService(string path, PrivateFileSystem files) : ISettingsService
{
    public const string FileName = "settings.json";

    private static readonly JsonSerializerOptions Json = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        WriteIndented = true,
        Converters = { new JsonStringEnumConverter(JsonNamingPolicy.CamelCase) },
    };

    private readonly object _gate = new();
    private readonly SemaphoreSlim _writeGate = new(1, 1);
    private AppSettings? _current;

    /// <summary>Файл в <see cref="IAppPaths.ConfigDir"/>.</summary>
    public static JsonSettingsService ForPaths(IAppPaths paths, PrivateFileSystem files) =>
        new(Path.Combine(paths.ConfigDir, FileName), files);

    public string FilePath => path;

    public event EventHandler<AppSettings>? Changed;

    public AppSettings Current
    {
        get
        {
            lock (_gate) return _current ??= Load();
        }
    }

    public TimeSpan ClipboardClearAfter => Current.ClipboardClearAfter;

    public async Task SaveAsync(AppSettings settings, CancellationToken ct = default)
    {
        ArgumentNullException.ThrowIfNull(settings);
        var normalized = settings.Normalize();
        await _writeGate.WaitAsync(ct);   // без ConfigureAwait(false): Changed — в потоке вызывающего (UI)
        try
        {
            var bytes = JsonSerializer.SerializeToUtf8Bytes(normalized, Json);
            await Task.Run(() => files.WriteAllBytesAtomic(path, bytes), ct);
            lock (_gate) _current = normalized;
        }
        finally { _writeGate.Release(); }
        Changed?.Invoke(this, normalized);
    }

    private AppSettings Load()
    {
        try
        {
            var bytes = files.ReadAllBytesOrNull(path);
            if (bytes is null || bytes.Length == 0) return AppSettings.Default;
            return (JsonSerializer.Deserialize<AppSettings>(bytes, Json) ?? AppSettings.Default).Normalize();
        }
        catch (Exception e) when (e is JsonException or IOException or UnauthorizedAccessException or NotSupportedException)
        {
            return AppSettings.Default;
        }
    }
}
