using Sanduq.App.Services;

namespace Sanduq.App.Tests;

public sealed class PasswordStrengthTests
{
    [Theory]
    [InlineData("")]
    [InlineData(null)]
    public void Empty_IsNone(string? password)
    {
        Assert.Equal(0, PasswordStrength.Score(password));
        Assert.Equal(PasswordStrengthLevel.None, PasswordStrength.Level(password));
    }

    [Theory]
    [InlineData("Ab1!")]                   // короче минимума
    [InlineData("aaaaaaaaaaaaaaaa")]       // повторы
    [InlineData("1234567890123")]          // последовательность
    [InlineData("password12345")]          // частое слово
    [InlineData("qwertyqwertyqwerty")]
    public void Weak(string password) => Assert.Equal(PasswordStrengthLevel.Weak, PasswordStrength.Level(password));

    [Theory]
    [InlineData("Tq7#vL2!mZ9@xR4$")]
    [InlineData("correct horse battery staple")]
    [InlineData("Сундук-для-паролей-2026")]
    public void Strong(string password) => Assert.Equal(PasswordStrengthLevel.Strong, PasswordStrength.Level(password));

    [Fact]
    public void LongerIsNotWeaker()
    {
        Assert.True(PasswordStrength.EstimateBits("mZ9xR4tq7vL2") <= PasswordStrength.EstimateBits("mZ9xR4tq7vL2kP8w"));
    }
}
