using System.Security.Cryptography;
using System.Text;
using Sanduq.Platform;

namespace Sanduq.App.Services.Clipboard;

/// <summary>
/// <see cref="ISecureClipboard"/> поверх буфера Avalonia (ARCHITECTURE.md §2.3, «Буфер обмена»):
/// текст + маркер ОС; через <c>clearAfter</c> и при блокировке хранилища буфер очищается, только если
/// в нём всё ещё наш текст. Скопированное значение не логируется и не хранится: для сравнения — HMAC
/// со случайным ключом процесса.
/// </summary>
public sealed class SecureClipboard : ISecureClipboard, IDisposable
{
    private readonly IClipboardBackend _backend;
    private readonly ClipboardSecretMarker _marker;
    private readonly IVaultSession _session;
    private readonly TimeProvider _time;
    private readonly byte[] _fingerprintKey = RandomNumberGenerator.GetBytes(32);
    private readonly object _gate = new();

    private ITimer? _timer;
    private byte[]? _fingerprint;   // наш текст в буфере (HMAC), null — ничего не ждём
    private long _generation;
    private volatile bool _markerFailed;
    private bool _disposed;

    public SecureClipboard(IClipboardBackend backend, ClipboardSecretMarker marker, IVaultSession session, TimeProvider? time = null)
    {
        _backend = backend ?? throw new ArgumentNullException(nameof(backend));
        _session = session ?? throw new ArgumentNullException(nameof(session));
        _marker = marker;
        _time = time ?? TimeProvider.System;
        _session.Locked += OnVaultLocked;
    }

    /// <summary>Что поддерживается (Настройки). Меняется, если буфер отверг маркер, — <see cref="SupportChanged"/>.</summary>
    public SecureClipboardSupport Support => new(_marker, _marker != ClipboardSecretMarker.None && !_markerFailed);

    public event EventHandler? SupportChanged;

    /// <summary>
    /// Секрет больше не отслеживается: буфер очищен или там уже чужие данные (таймер, блокировка, выход).
    /// Может прийти из фонового потока.
    /// </summary>
    public event EventHandler? Released;

    /// <summary>Сейчас ждём очистки нашего текста.</summary>
    public bool HasPendingSecret { get { lock (_gate) return _fingerprint is not null; } }

    public async Task SetSecretAsync(string text, TimeSpan clearAfter)
    {
        ArgumentNullException.ThrowIfNull(text);
        if (clearAfter <= TimeSpan.Zero) throw new ArgumentOutOfRangeException(nameof(clearAfter));
        ObjectDisposedException.ThrowIf(_disposed, this);

        var markers = _markerFailed ? [] : SecretClipboardFormats.For(_marker);
        try
        {
            await _backend.SetAsync(SecretDataTransfer.Create(text, markers)).ConfigureAwait(false);
        }
        catch (Exception) when (markers.Count > 0)
        {
            // Запасной вариант: буфер не принял дополнительный формат — только текст (видно в Настройках).
            _markerFailed = true;
            SupportChanged?.Invoke(this, EventArgs.Empty);
            await _backend.SetAsync(SecretDataTransfer.Create(text, [])).ConfigureAwait(false);
        }

        var fingerprint = Fingerprint(text);
        lock (_gate)
        {
            _generation++;
            _fingerprint = fingerprint;
            _timer?.Dispose();
            _timer = _time.CreateTimer(OnTimer, _generation, clearAfter, Timeout.InfiniteTimeSpan);
        }
    }

    /// <summary>Очистить сейчас, если в буфере всё ещё наш текст (блокировка, выход из приложения).</summary>
    public Task ClearNowAsync() => ClearIfOursAsync(generation: null);

    public void Dispose()
    {
        lock (_gate)
        {
            if (_disposed) return;
            _disposed = true;
            _timer?.Dispose();
            _timer = null;
            _fingerprint = null;
        }
        _session.Locked -= OnVaultLocked;
    }

    private void OnTimer(object? state) => _ = ClearIfOursAsync((long)state!);

    private void OnVaultLocked(object? sender, EventArgs e) => _ = ClearNowAsync();

    /// <param name="generation">Таймер какого копирования; <c>null</c> — любого (немедленная очистка).</param>
    private async Task ClearIfOursAsync(long? generation)
    {
        byte[] expected;
        lock (_gate)
        {
            if (_fingerprint is null || (generation is { } g && g != _generation)) return;
            expected = _fingerprint;
            generation = _generation;
        }

        try
        {
            var current = await _backend.TryGetTextAsync().ConfigureAwait(false);
            // Пользователь скопировал что-то другое после нас — не трогаем.
            if (current is not null && CryptographicOperations.FixedTimeEquals(Fingerprint(current), expected))
                await _backend.ClearAsync().ConfigureAwait(false);
        }
        catch (Exception)
        {
            // Буфер недоступен (окно закрыто, ОС отказала). Значение не логируем; повторять некому.
        }

        bool released;
        lock (_gate)
        {
            released = _fingerprint is not null && _generation == generation;
            if (released)
            {
                _fingerprint = null;
                _timer?.Dispose();
                _timer = null;
            }
        }
        if (released) Released?.Invoke(this, EventArgs.Empty);
    }

    private byte[] Fingerprint(string text)
    {
        var bytes = Encoding.UTF8.GetBytes(text);
        try { return HMACSHA256.HashData(_fingerprintKey, bytes); }
        finally { CryptographicOperations.ZeroMemory(bytes); }
    }
}
