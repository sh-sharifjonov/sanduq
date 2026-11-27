namespace Sanduq.App.Services;

/// <summary>Выбор формы числительного (русский): 1 запись, 2 записи, 5 записей; 21 запись, 11 записей.</summary>
public static class RussianPlural
{
    public enum Form { One, Few, Many }

    public static Form Of(int n)
    {
        n = Math.Abs(n);
        var mod10 = n % 10;
        var mod100 = n % 100;
        if (mod10 == 1 && mod100 != 11) return Form.One;
        if (mod10 is >= 2 and <= 4 && mod100 is < 12 or > 14) return Form.Few;
        return Form.Many;
    }

    /// <summary>Строка с числом: <paramref name="forms"/> — «{0} запись|{0} записи|{0} записей».</summary>
    public static string Format(int n, string forms)
    {
        var parts = forms.Split('|');
        if (parts.Length != 3) throw new ArgumentException("Expected three plural forms separated by '|'.", nameof(forms));
        var form = parts[(int)Of(n)];
        return string.Format(System.Globalization.CultureInfo.CurrentCulture, form, n);
    }
}
