using Sanduq.App.Resources;
using Sanduq.App.ViewModels;
using Sanduq.Platform;

namespace Sanduq.App.Services.Clipboard;

/// <summary>Что скопировано — для текста toast.</summary>
public enum CopiedItem { Password, Login, Value }

/// <summary>
/// Копирование из записи (кнопки ⧉, <c>Ctrl+C</c> / <c>Ctrl+B</c>): безопасный буфер + toast с обратным
/// отсчётом. Таймаут — <see cref="IClipboardClearSettings"/>.
/// </summary>
public interface ISecretCopyService
{
    /// <returns><c>false</c> — буфер недоступен (показан toast с ошибкой).</returns>
    Task<bool> CopyAsync(string text, CopiedItem item = CopiedItem.Password);
}

public sealed class SecretCopyService : ISecretCopyService, IDisposable
{
    private readonly ISecureClipboard _clipboard;
    private readonly IClipboardClearSettings _settings;
    private readonly ToastViewModel _toast;
    private readonly SecureClipboard? _tracked;

    public SecretCopyService(ISecureClipboard clipboard, IClipboardClearSettings settings, ToastViewModel toast)
    {
        _clipboard = clipboard ?? throw new ArgumentNullException(nameof(clipboard));
        _settings = settings ?? throw new ArgumentNullException(nameof(settings));
        _toast = toast ?? throw new ArgumentNullException(nameof(toast));
        // Буфер очищен раньше срока (блокировка) или уже не наш — отсчёт больше не правда.
        _tracked = clipboard as SecureClipboard;
        if (_tracked is not null) _tracked.Released += OnReleased;
    }

    public async Task<bool> CopyAsync(string text, CopiedItem item = CopiedItem.Password)
    {
        ArgumentNullException.ThrowIfNull(text);
        var clearAfter = _settings.ClipboardClearAfter;
        try
        {
            await _clipboard.SetSecretAsync(text, clearAfter);
        }
        catch (Exception)
        {
            // Без подробностей и без значения в логах.
            _toast.ShowMessage(Strings.ToastCopyFailed);
            return false;
        }
        _toast.ShowCountdown(MessageFor(item), Strings.ToastClearsIn, clearAfter);
        return true;
    }

    public void Dispose()
    {
        if (_tracked is not null) _tracked.Released -= OnReleased;
    }

    private void OnReleased(object? sender, EventArgs e) => _toast.Hide();

    private static string MessageFor(CopiedItem item) => item switch
    {
        CopiedItem.Password => Strings.ToastCopiedPassword,
        CopiedItem.Login => Strings.ToastCopiedLogin,
        _ => Strings.ToastCopiedValue,
    };
}
