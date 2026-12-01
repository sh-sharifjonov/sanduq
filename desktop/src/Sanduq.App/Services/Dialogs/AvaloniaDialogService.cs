using Avalonia.Controls;
using Microsoft.Extensions.DependencyInjection;
using Sanduq.App.ViewModels;
using Sanduq.App.Views;

namespace Sanduq.App.Services;

/// <summary>
/// <see cref="IDialogService"/> поверх окон Avalonia. Окно-владелец задаёт <see cref="SetOwner"/>
/// (<c>App.CreateMainWindow</c>); пока его нет — ничего не открывается.
/// В диалогах работают автоблокировка (ввод, <c>Ctrl/Cmd+L</c>) и горячие клавиши (<c>Ctrl+S</c>, <c>Ctrl+G</c>).
/// </summary>
public sealed class AvaloniaDialogService(IServiceProvider services) : IDialogService
{
    private Window? _owner;
    private Window? _editorWindow;
    private Window? _generatorWindow;
    private Window? _settingsWindow;

    /// <summary>Открытое окно редактора (для тестов); <c>null</c> — закрыто.</summary>
    public Window? EditorWindow => _editorWindow;

    /// <summary>Открытое окно генератора (для тестов); <c>null</c> — закрыто.</summary>
    public Window? GeneratorWindow => _generatorWindow;

    /// <summary>Открытое окно настроек (для тестов); <c>null</c> — закрыто.</summary>
    public Window? SettingsWindow => _settingsWindow;

    public void SetOwner(Window owner)
    {
        ArgumentNullException.ThrowIfNull(owner);
        _owner = owner;
        owner.Closed += (_, _) => { CloseEntryEditor(); CloseGenerator(); CloseSettings(); };
    }

    public void ShowEntryEditor(EntryEditorViewModel editor)
    {
        ArgumentNullException.ThrowIfNull(editor);
        if (_owner is null) return;
        CloseEntryEditor();

        var window = new EntryEditorWindow { DataContext = editor };
        Prepare(window);
        window.Closed += (_, _) =>
        {
            if (ReferenceEquals(_editorWindow, window)) _editorWindow = null;
            // Закрыли крестиком / Alt+F4 — это «Отмена»; после сохранения редактор уже сброшен.
            editor.NotifyDialogClosed();
        };
        _editorWindow = window;
        _ = window.ShowDialog(_owner);   // модально; завершение ждать не нужно
    }

    public void CloseEntryEditor()
    {
        var window = _editorWindow;
        _editorWindow = null;
        window?.Close();
    }

    public void ShowGenerator(PasswordGeneratorViewModel generator)
    {
        ArgumentNullException.ThrowIfNull(generator);
        if (_owner is null) return;
        if (_generatorWindow is { } existing)
        {
            existing.Activate();
            return;
        }

        var window = new GeneratorWindow { DataContext = generator };
        Prepare(window);
        window.Closed += (_, _) =>
        {
            if (ReferenceEquals(_generatorWindow, window)) _generatorWindow = null;
            generator.Reset();   // сгенерированное значение не хранится после закрытия
        };
        _generatorWindow = window;
        window.Show(_owner);
    }

    public void CloseGenerator()
    {
        var window = _generatorWindow;
        _generatorWindow = null;
        window?.Close();
    }

    public void ShowSettings()
    {
        if (_owner is null) return;
        if (_settingsWindow is { } existing)
        {
            existing.Activate();
            return;
        }

        var settings = services.GetRequiredService<SettingsViewModel>();
        var window = new SettingsWindow { DataContext = settings };
        Prepare(window);
        window.Closed += (_, _) =>
        {
            if (ReferenceEquals(_settingsWindow, window)) _settingsWindow = null;
            settings.OnNavigatedFrom();   // введённые пароли не переживают окно
        };
        _settingsWindow = window;
        window.Show(_owner);
    }

    public void CloseSettings()
    {
        var window = _settingsWindow;
        _settingsWindow = null;
        window?.Close();
    }

    private void Prepare(Window window)
    {
        var shortcuts = services.GetRequiredService<KeyboardShortcuts>();
        if (services.GetService<AutoLockService>() is { } autoLock) AutoLockWindowBinding.Attach(window, autoLock, shortcuts);
        EditorShortcutsBinding.AttachDialog(window, services.GetRequiredService<INavigationService>(), shortcuts);
    }
}
