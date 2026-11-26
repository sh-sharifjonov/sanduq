using System.Security.Cryptography;
using System.Text;

namespace Sanduq.Platform.Secrets;

internal static class SecretKey
{
    public const int MaxLength = 200;

    public static void Validate(string key)
    {
        ArgumentNullException.ThrowIfNull(key);
        if (key.Length is 0 or > MaxLength)
            throw new ArgumentException($"Secret key must be 1-{MaxLength} characters.", nameof(key));
    }

    /// <summary>Имя файла для ключа: hex(SHA-256(UTF-8 key)) — безопасно для любой ФС.</summary>
    public static string FileName(string key, string extension) =>
        Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(key))).ToLowerInvariant() + extension;
}
