using System.Security.Cryptography;

namespace Sanduq.Core.Crypto;

/// <summary>Параметры генератора (SECURITY.md §5). Значения по умолчанию — как в UI.</summary>
public sealed record PasswordOptions
{
    public const int MinLength = 8;
    public const int MaxLength = 128;
    public const int DefaultLength = 20;

    public int Length { get; init; } = DefaultLength;
    public bool Lowercase { get; init; } = true;
    public bool Uppercase { get; init; } = true;
    public bool Digits { get; init; } = true;
    public bool Symbols { get; init; } = true;
    /// <summary>Исключить похожие символы <c>Il1O0</c>.</summary>
    public bool ExcludeSimilar { get; init; }
}

/// <summary>
/// Генератор паролей (SECURITY.md §5). Источник — CSPRNG (<see cref="RandomNumberGenerator.GetInt32(int)"/>,
/// внутри rejection sampling, без смещения от <c>% n</c>). Гарантия «хотя бы один символ из каждого набора» —
/// тоже отбраковкой: пароль без какого-то набора генерируется заново, поэтому результат равномерно
/// распределён среди всех допустимых паролей. Та же логика — <c>generatePassword</c> в sanduq.ts.
/// </summary>
public static class PasswordGenerator
{
    public const string LowercaseChars = "abcdefghijklmnopqrstuvwxyz";
    public const string UppercaseChars = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
    public const string DigitChars = "0123456789";
    public const string SymbolChars = "!@#$%^&*()-_=+[]{};:,.?";
    public const string SimilarChars = "Il1O0";

    /// <summary>Выбранные наборы с учётом <see cref="PasswordOptions.ExcludeSimilar"/>.</summary>
    public static IReadOnlyList<string> CharSets(PasswordOptions options)
    {
        var sets = new List<string>();
        if (options.Lowercase) sets.Add(LowercaseChars);
        if (options.Uppercase) sets.Add(UppercaseChars);
        if (options.Digits) sets.Add(DigitChars);
        if (options.Symbols) sets.Add(SymbolChars);
        return options.ExcludeSimilar
            ? sets.Select(s => new string(s.Where(c => !SimilarChars.Contains(c)).ToArray())).ToList()
            : sets;
    }

    /// <summary>Оценка энтропии в битах: длина × log2(размер алфавита). Для индикатора силы в UI.</summary>
    public static double EntropyBits(PasswordOptions options)
    {
        Validate(options);
        return options.Length * Math.Log2(CharSets(options).Sum(s => s.Length));
    }

    public static string Generate(PasswordOptions? options = null)
    {
        options ??= new PasswordOptions();
        Validate(options);
        var sets = CharSets(options);
        var alphabet = string.Concat(sets);

        var buffer = new char[options.Length];
        try
        {
            while (true)
            {
                for (var i = 0; i < buffer.Length; i++)
                    buffer[i] = alphabet[RandomNumberGenerator.GetInt32(alphabet.Length)];
                if (sets.All(set => buffer.AsSpan().IndexOfAny(set) >= 0))
                    return new string(buffer);
            }
        }
        finally { Array.Clear(buffer); }
    }

    private static void Validate(PasswordOptions options)
    {
        if (options.Length is < PasswordOptions.MinLength or > PasswordOptions.MaxLength)
            throw new ArgumentOutOfRangeException(nameof(options),
                $"Length must be {PasswordOptions.MinLength}–{PasswordOptions.MaxLength}.");
        if (!(options.Lowercase || options.Uppercase || options.Digits || options.Symbols))
            throw new ArgumentException("At least one character set must be selected.", nameof(options));
    }
}
