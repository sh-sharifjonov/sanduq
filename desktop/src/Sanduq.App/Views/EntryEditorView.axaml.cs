using Avalonia.Controls;
using Avalonia.Input;
using Avalonia.Interactivity;
using Sanduq.App.ViewModels;

namespace Sanduq.App.Views;

/// <summary>Редактор записи. Код — только Esc: закрывает popover генератора, затем сам редактор.</summary>
public partial class EntryEditorView : UserControl
{
    public EntryEditorView()
    {
        InitializeComponent();
        AddHandler(KeyDownEvent, OnKeyDown, RoutingStrategies.Bubble);
    }

    private void OnKeyDown(object? sender, KeyEventArgs e)
    {
        if (e.Key != Key.Escape || DataContext is not EntryEditorViewModel editor) return;
        if (editor.IsGeneratorOpen) editor.IsGeneratorOpen = false;
        else editor.CancelCommand.Execute(null);
        e.Handled = true;
    }
}
