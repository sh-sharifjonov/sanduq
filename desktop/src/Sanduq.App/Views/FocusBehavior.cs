using Avalonia;
using Avalonia.Controls;
using Avalonia.Threading;

namespace Sanduq.App.Views;

/// <summary>Поле получает фокус и выделяет текст, когда становится видимым (переименование папки в дереве).</summary>
public static class FocusBehavior
{
    public static readonly AttachedProperty<bool> FocusWhenVisibleProperty =
        AvaloniaProperty.RegisterAttached<TextBox, bool>("FocusWhenVisible", typeof(FocusBehavior));

    static FocusBehavior()
    {
        FocusWhenVisibleProperty.Changed.AddClassHandler<TextBox>((box, e) =>
        {
            if (e.NewValue is true) box.PropertyChanged += OnPropertyChanged;
            else box.PropertyChanged -= OnPropertyChanged;
        });
    }

    public static bool GetFocusWhenVisible(TextBox box) => box.GetValue(FocusWhenVisibleProperty);
    public static void SetFocusWhenVisible(TextBox box, bool value) => box.SetValue(FocusWhenVisibleProperty, value);

    private static void OnPropertyChanged(object? sender, AvaloniaPropertyChangedEventArgs e)
    {
        if (sender is not TextBox box || e.Property != Visual.IsVisibleProperty || e.NewValue is not true) return;
        Dispatcher.UIThread.Post(() =>
        {
            box.Focus();
            box.SelectAll();
        });
    }
}
