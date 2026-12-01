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
    public void Characters_MatchExpectedDistribution_ChiSquare()
    {
        // 85 символов, 40 000 выборок. χ² с 84 степенями свободы: критическое значение для p = 1e-6 ≈ 165.
        // Ожидаемое — не 1/85: генератор равномерен по паролям, где есть все наборы (ExpectedShare).
        var sets = PasswordGenerator.CharSets(new());
        var share = ExpectedShare(sets.Select(s => s.Length).ToArray(), 20);
        var counts = sets.SelectMany(s => s).ToDictionary(c => c, _ => 0);
        const int passwords = 2_000;
        for (var i = 0; i < passwords; i++)
            foreach (var c in PasswordGenerator.Generate()) counts[c]++;

        var chi2 = 0.0;
        for (var k = 0; k < sets.Count; k++)
        {
            var expected = passwords * 20.0 * share[k];
            chi2 += sets[k].Sum(c => (counts[c] - expected) * (counts[c] - expected) / expected);
        }
        Assert.True(chi2 < 165, $"chi-square {chi2:F1} too high — distribution is biased");
    }

    [Fact]
    public void ExpectedShare_SmallSetsSlightlyOverRepresented_SumsToOne()
    {
        var sizes = PasswordGenerator.CharSets(new()).Select(s => s.Length).ToArray();
        var share = ExpectedShare(sizes, 20);
        Assert.Equal(1.0, sizes.Select((size, k) => size * share[k]).Sum(), 12);
        Assert.True(share[2] > 1.0 / 85 && share[0] < 1.0 / 85);   // цифры чаще, буквы реже
    }

    /// <summary>
    /// Доля одного символа набора k среди паролей длины <paramref name="length"/>, где есть все наборы:
    /// P(символ из k в позиции 1 | пароль валиден), точно через включения-исключения.
    /// </summary>
    private static double[] ExpectedShare(int[] sizes, int length)
    {
        var total = (double)sizes.Sum();
        double Cover(int[] required, int n)
        {
            var p = 0.0;
            for (var sub = 0; sub < 1 << required.Length; sub++)
            {
                var missing = 0; var bits = 0;
                for (var i = 0; i < required.Length; i++)
                    if ((sub & (1 << i)) != 0) { missing += sizes[required[i]]; bits++; }
                p += (bits % 2 == 1 ? -1 : 1) * Math.Pow((total - missing) / total, n);
            }
            return p;
        }
        var all = Enumerable.Range(0, sizes.Length).ToArray();
        var valid = Cover(all, length);
        return sizes.Select((size, k) => size / total * Cover(all.Where(j => j != k).ToArray(), length - 1) / valid / size).ToArray();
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
