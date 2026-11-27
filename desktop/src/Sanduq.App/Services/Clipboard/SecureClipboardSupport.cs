using Sanduq.App.Resources;
using Sanduq.Platform;

namespace Sanduq.App.Services.Clipboard;

/// <summary>
/// Для блока «что поддерживается» в Настройках → Безопасность: какой маркер ставится и сработал ли он.
/// </summary>
/// <param name="Marker">Маркер этой ОС (<see cref="ClipboardSecretMarker.None"/> — его нет).</param>
/// <param name="IsMarkerApplied">
/// <c>false</c> — маркера нет или буфер отказался принять дополнительный формат: копируется только текст
/// (запасной вариант), очистка по таймеру работает.
/// </param>
public sealed record SecureClipboardSupport(ClipboardSecretMarker Marker, bool IsMarkerApplied)
{
    public string Description => !IsMarkerApplied ? Strings.ClipboardSupportFallback : Marker switch
    {
        ClipboardSecretMarker.Windows => Strings.ClipboardSupportWindows,
        ClipboardSecretMarker.MacOS => Strings.ClipboardSupportMacOS,
        ClipboardSecretMarker.Kde => Strings.ClipboardSupportKde,
        _ => Strings.ClipboardSupportFallback,
    };
}
