using Sanduq.Core.Crypto;

namespace Sanduq.Core.Tests;

/// <summary>SECURITY.md §5. Сгенерированные пароли в вывод тестов не попадают.</summary>
public class PasswordGeneratorTests
{
    [Fact]
    public void Defaults_Length20_AllSets()
    {
        var p = PasswordGenerator.Generate();
        Assert.Equal(20, p.Length);
        Assert.True(p.All(c => string.Concat(PasswordGenerator.CharSets(new())).Contains(c)));
    }

    [Theory]
    [InlineData(8)]
    [InlineData(57)]
    [InlineData(128)]
    public void Length_IsRespected(int length) =>
        Assert.Equal(length, PasswordGenerator.Generate(new PasswordOptions { Length = length }).Length);

    [Theory]
    [InlineData(7)]
    [InlineData(129)]
    [InlineData(0)]
    public void Length_OutOfRange_Throws(int length) =>
        Assert.Throws<ArgumentOutOfRangeException>(() => PasswordGenerator.Generate(new PasswordOptions { Length = length }));

    [Fact]
    public void NoSets_Throws() =>
        Assert.Throws<ArgumentException>(() => PasswordGenerator.Generate(
            new PasswordOptions { Lowercase = false, Uppercase = false, Digits = false, Symbols = false }));

    [Fact]
    public void EverySelectedSet_IsPresent_EvenAtMinimumLength()
    {
        var options = new PasswordOptions { Length = 8 };
        var sets = PasswordGenerator.CharSets(options);
        for (var i = 0; i < 2_000; i++)
        {
            var p = PasswordGenerator.Generate(options);
            Assert.True(sets.All(set => p.IndexOfAny(set.ToCharArray()) >= 0), "a selected set is missing");
        }
    }

    [Theory]
    [InlineData(true, false, false, false, PasswordGenerator.LowercaseChars)]
    [InlineData(false, true, false, false, PasswordGenerator.UppercaseChars)]
    [InlineData(false, false, true, false, PasswordGenerator.DigitChars)]
    [InlineData(false, false, false, true, PasswordGenerator.SymbolChars)]
    public void OnlySelectedSets_AreUsed(bool lower, bool upper, bool digits, bool symbols, string allowed)
    {
        var options = new PasswordOptions { Lowercase = lower, Uppercase = upper, Digits = digits, Symbols = symbols, Length = 64 };
        for (var i = 0; i < 50; i++)
            Assert.True(PasswordGenerator.Generate(options).All(allowed.Contains), "character outside the selected set");
    }

    [Fact]
    public void ExcludeSimilar_RemovesIl1O0()
    {
        var options = new PasswordOptions { ExcludeSimilar = true, Length = 128 };
        Assert.DoesNotContain(PasswordGenerator.CharSets(options), s => s.IndexOfAny(PasswordGenerator.SimilarChars.ToCharArray()) >= 0);
        for (var i = 0; i < 200; i++)
            Assert.True(PasswordGenerator.Generate(options).IndexOfAny(PasswordGenerator.SimilarChars.ToCharArray()) < 0,
                "similar character present");
    }

    [Fact]
    public void Alphabet_Sizes()
    {
        Assert.Equal(26 + 26 + 10 + 23, PasswordGenerator.CharSets(new()).Sum(s => s.Length));
        Assert.Equal(85 - 5, PasswordGenerator.CharSets(new() { ExcludeSimilar = true }).Sum(s => s.Length));
        Assert.Equal(20 * Math.Log2(85), PasswordGenerator.EntropyBits(new()), 6);
    }

    [Fact]
    public void Characters_AreUniformlyDistributed_ChiSquare()
    {
        // 85 символов, 40 000 выборок: ожидаемо ~470 на символ. χ² с 84 степенями свободы:
        // критическое значение для p = 1e-6 ≈ 165 — ложное падение практически исключено.
        var alphabet = string.Concat(PasswordGenerator.CharSets(new()));
        var counts = alphabet.ToDictionary(c => c, _ => 0);
        const int passwords = 2_000;
        for (var i = 0; i < passwords; i++)
            foreach (var c in PasswordGenerator.Generate()) counts[c]++;

        var expected = passwords * 20.0 / alphabet.Length;
        var chi2 = counts.Values.Sum(o => (o - expected) * (o - expected) / expected);
        Assert.True(chi2 < 165, $"chi-square {chi2:F1} too high — distribution is biased");
    }

    [Fact]
    public void Positions_MatchUniformDistributionOverValidPasswords()
    {
        // Пароль равномерен среди допустимых (все наборы есть), поэтому P(позиция — строчная) — не 26/85,
        // а условная вероятность; считаем её точно включением-исключением и сверяем первую и последнюю позиции.
        const int length = 8, n = 20_000;
        int[] sizes = [26, 26, 10, 23];
        double Count(bool firstLower)
        {
            double total = 0;
            for (var mask = 0; mask < 16; mask++)   // mask — наборы, которых нет
            {
                if (firstLower && (mask & 1) != 0) continue;
                var avail = Enumerable.Range(0, 4).Where(i => (mask & (1 << i)) == 0).Sum(i => sizes[i]);
                var sign = int.PopCount(mask) % 2 == 0 ? 1 : -1;
                total += sign * (firstLower ? 26 * Math.Pow(avail, length - 1) : Math.Pow(avail, length));
            }
            return total;
        }
        var p = Count(true) / Count(false);   // ≈ 0.2812

        int first = 0, last = 0;
        for (var i = 0; i < n; i++)
        {
            var pw = PasswordGenerator.Generate(new PasswordOptions { Length = length });
            if (char.IsAsciiLetterLower(pw[0])) first++;
            if (char.IsAsciiLetterLower(pw[^1])) last++;
        }
        var sigma = Math.Sqrt(n * p * (1 - p));
        Assert.InRange(first, n * p - 6 * sigma, n * p + 6 * sigma);
        Assert.InRange(last, n * p - 6 * sigma, n * p + 6 * sigma);
    }

    [Fact]
    public void Passwords_AreDistinct()
    {
        var set = new HashSet<string>();
        for (var i = 0; i < 1_000; i++) Assert.True(set.Add(PasswordGenerator.Generate()), "duplicate password");
    }
}
