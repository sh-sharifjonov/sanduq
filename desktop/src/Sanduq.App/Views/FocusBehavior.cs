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
            if (e.NewValue is true)
            {
                box.PropertyChanged += OnPropertyChanged;
                box.AttachedToVisualTree += OnAttached;
            }
            else
            {
                box.PropertyChanged -= OnPropertyChanged;
                box.AttachedToVisualTree -= OnAttached;
            }
        });
    }

    public static bool GetFocusWhenVisible(TextBox box) => box.GetValue(FocusWhenVisibleProperty);
    public static void SetFocusWhenVisible(TextBox box, bool value) => box.SetValue(FocusWhenVisibleProperty, value);

    private static void OnPropertyChanged(object? sender, AvaloniaPropertyChangedEventArgs e)
    {
        if (sender is TextBox box && e.Property == Visual.IsVisibleProperty && e.NewValue is true) FocusLater(box);
    }

    /// <summary>
    /// Контейнер узла дерева создаётся лениво (новая папка, раскрытый родитель): поле уже видимо к моменту
    /// появления в визуальном дереве, смены <c>IsVisible</c> нет — фокус нужен и здесь.
    /// </summary>
    private static void OnAttached(object? sender, VisualTreeAttachmentEventArgs e)
    {
        if (sender is TextBox { IsVisible: true } box) FocusLater(box);
    }

    // Background — после раскладки и после того, как TreeView/кнопка закончили свою обработку фокуса
    // (выбор новой папки и клик «+» иначе забирают фокус обратно).
    private static void FocusLater(TextBox box) => Dispatcher.UIThread.Post(() =>
    {
        if (!box.IsVisible || !box.IsEffectivelyVisible) return;
        box.Focus();
        box.SelectAll();
    }, DispatcherPriority.Background);
}
