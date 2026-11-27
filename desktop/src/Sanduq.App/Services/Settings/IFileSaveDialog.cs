using Avalonia;
using Avalonia.Controls;
using Avalonia.Controls.ApplicationLifetimes;
using Avalonia.Platform.Storage;

namespace Sanduq.App.Services;

/// <summary>Системный диалог «Сохранить как» (экспорт <c>.sanduq</c>).</summary>
public interface IFileSaveDialog
{
    /// <summary>Поток для записи выбранного файла (содержимое уже усечено) или <c>null</c> — пользователь отменил.</summary>
    Task<Stream?> OpenSaveStreamAsync(string suggestedFileName, CancellationToken ct = default);
}

/// <summary>Диалог главного окна (<see cref="IStorageProvider.SaveFilePickerAsync"/>).</summary>
public sealed class AvaloniaFileSaveDialog : IFileSaveDialog
{
    public async Task<Stream?> OpenSaveStreamAsync(string suggestedFileName, CancellationToken ct = default)
    {
        var window = (Application.Current?.ApplicationLifetime as IClassicDesktopStyleApplicationLifetime)?.MainWindow;
        if (TopLevel.GetTopLevel(window) is not { } top) return null;
        var file = await top.StorageProvider.SaveFilePickerAsync(new FilePickerSaveOptions
        {
            SuggestedFileName = suggestedFileName,
            DefaultExtension = "sanduq",
            ShowOverwritePrompt = true,
            FileTypeChoices = [new FilePickerFileType("Sanduq") { Patterns = ["*.sanduq"] }],
        });
        if (file is null) return null;
        using (file)
        {
            var stream = await file.OpenWriteAsync();
            if (stream.CanSeek) stream.SetLength(0);
            return stream;
        }
    }
}
