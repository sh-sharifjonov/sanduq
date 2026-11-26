using System.Runtime.Versioning;
using System.Security.Cryptography;
using System.Text;

namespace Sanduq.Platform.Secrets;

/// <summary>
/// Windows: DPAPI CurrentUser (<see cref="ProtectedData"/>). Каждый секрет — файл
/// <c>DataDir\secrets\{hex(SHA-256(key))}.dpapi</c>; дополнительная энтропия DPAPI — <c>"sanduq-secret:" + key</c>
/// (блоб нельзя подложить под другой ключ). Расшифровать может только этот пользователь Windows.
/// </summary>
[SupportedOSPlatform("windows")]
public sealed class DpapiSecretStore(PrivateFileSystem files, string directory) : ISecretStore
{
    public const string DirectoryName = "secrets";

    public bool IsOsBacked => true;

    public Task SetAsync(string key, byte[] secret)
    {
        SecretKey.Validate(key);
        ArgumentNullException.ThrowIfNull(secret);
        var blob = ProtectedData.Protect(secret, Entropy(key), DataProtectionScope.CurrentUser);
        files.WriteAllBytesAtomic(PathFor(key), blob);
        return Task.CompletedTask;
    }

    public Task<byte[]?> GetAsync(string key)
    {
        SecretKey.Validate(key);
        var blob = files.ReadAllBytesOrNull(PathFor(key));
        if (blob is null) return Task.FromResult<byte[]?>(null);
        try
        {
            return Task.FromResult<byte[]?>(ProtectedData.Unprotect(blob, Entropy(key), DataProtectionScope.CurrentUser));
        }
        catch (CryptographicException e)
        {
            throw new SecretStoreException("Stored secret cannot be decrypted by DPAPI for this user.", e);
        }
    }

    public Task DeleteAsync(string key)
    {
        SecretKey.Validate(key);
        files.DeleteIfExists(PathFor(key));
        return Task.CompletedTask;
    }

    private string PathFor(string key) => Path.Combine(directory, SecretKey.FileName(key, ".dpapi"));

    private static byte[] Entropy(string key) => Encoding.UTF8.GetBytes("sanduq-secret:" + key);
}
