using Avalonia.Input;
using Sanduq.Platform;

namespace Sanduq.App.Services.Clipboard;

/// <summary>Содержимое буфера для секрета: текст и маркеры ОС (<see cref="SecretClipboardFormats"/>).</summary>
public static class SecretDataTransfer
{
    /// <summary>
    /// Один элемент: <see cref="DataFormat.Text"/> + по платформенному формату на каждый маркер
    /// (<see cref="DataFormat.CreateBytesPlatformFormat"/> передаёт имя ОС как есть: формат Windows,
    /// UTI macOS, MIME X11).
    /// </summary>
    public static DataTransfer Create(string text, IReadOnlyList<ClipboardMarkerFormat> markers)
    {
        ArgumentNullException.ThrowIfNull(text);
        ArgumentNullException.ThrowIfNull(markers);
        var item = new DataTransferItem();
        item.SetText(text);
        foreach (var marker in markers)
            item.Set(DataFormat.CreateBytesPlatformFormat(marker.Name), marker.Data);
        var transfer = new DataTransfer();
        transfer.Add(item);
        return transfer;
    }
}
