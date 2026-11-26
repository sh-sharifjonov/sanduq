namespace Sanduq.App.Services;

public enum PasswordStrengthLevel { None, Weak, Medium, Strong }

/// <summary>
/// Локальная оценка стойкости мастер-пароля (SECURITY.md §2: «zxcvbn-подобная, без сети»). Грубая энтропия
/// по длине и алфавиту минус штрафы за повторы, последовательности и частые слова. Только подсказка
/// пользователю: обязательное правило одно — длина ≥ <see cref="MinLength"/>.
/// </summary>
public static class PasswordStrength
{
    /// <summary>Минимальная длина мастер-пароля (SECURITY.md §2).</summary>
    public const int MinLength = 12;

    private static readonly string[] CommonFragments =
    [
        "password", "passw0rd", "qwerty", "йцукен", "123456", "111111", "abc123", "admin", "letmein",
        "welcome", "iloveyou", "monkey", "dragon", "пароль", "sanduq",
    ];

    /// <summary>Число сегментов индикатора (0–4).</summary>
    public static int Score(string? password)
    {
        if (string.IsNullOrEmpty(password)) return 0;
        var bits = EstimateBits(password);
        return bits switch { < 40 => 1, < 60 => 2, < 80 => 3, _ => 4 };
    }

    public static PasswordStrengthLevel Level(string? password)
    {
        if (string.IsNullOrEmpty(password)) return PasswordStrengthLevel.None;
        if (password.Length < MinLength) return PasswordStrengthLevel.Weak;
        return Score(password) switch
        {
            <= 2 => PasswordStrengthLevel.Weak,
            3 => PasswordStrengthLevel.Medium,
            _ => PasswordStrengthLevel.Strong,
        };
    }

    internal static double EstimateBits(string password)
    {
        int pool = 0;
        bool lower = false, upper = false, digit = false, symbol = false, other = false;
        foreach (var c in password)
        {
            if (c is >= 'a' and <= 'z') lower = true;
            else if (c is >= 'A' and <= 'Z') upper = true;
            else if (char.IsDigit(c)) digit = true;
            else if (c < 128) symbol = true;
            else other = true;   // кириллица и прочие алфавиты
        }
        if (lower) pool += 26;
        if (upper) pool += 26;
        if (digit) pool += 10;
        if (symbol) pool += 33;
        if (other) pool += 66;

        // Эффективная длина: повторы и монотонные последовательности (aaaa, 1234, abcd) почти ничего не добавляют.
        double effective = 0;
        for (int i = 0; i < password.Length; i++)
        {
            if (i > 0 && (password[i] == password[i - 1] || Math.Abs(password[i] - password[i - 1]) == 1))
                effective += 0.25;
            else effective += 1;
        }

        var lowered = password.ToLowerInvariant();
        foreach (var fragment in CommonFragments)
        {
            if (lowered.Contains(fragment, StringComparison.Ordinal))
                effective -= fragment.Length * 0.75;
        }

        var distinct = password.Distinct().Count();
        effective = Math.Min(effective, distinct * 2.0);
        return Math.Max(0, effective) * Math.Log2(Math.Max(pool, 1));
    }
}
