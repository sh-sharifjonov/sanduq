using System.Security.Cryptography;
using System.Text;

namespace Sanduq.Core.Crypto;

/// <summary>Криптографические операции формата v1 (см. docs/VAULT_FORMAT.md, разделы 1–2).</summary>
public static class VaultCrypto
{
    public const int KeyBytes = LibSodium.KeyBytes;
    public const int NonceBytes = LibSodium.NonceBytes;
    public const int TagBytes = LibSodium.TagBytes;
    public const int SaltBytes = LibSodium.SaltBytes;

    /// <summary>Мастер-пароль → байты: NFC + UTF-8. Вызывающий обязан затереть результат.</summary>
    public static byte[] PasswordToBytes(string password)
    {
        ArgumentNullException.ThrowIfNull(password);
        return Encoding.UTF8.GetBytes(password.Normalize(NormalizationForm.FormC));
    }

    /// <summary>KEK = Argon2id13(password, salt, ops, mem), 32 байта.</summary>
    public static byte[] DeriveKey(string password, byte[] salt, KdfParams kdf)
    {
        if (salt.Length != SaltBytes) throw new ArgumentException($"Salt must be {SaltBytes} bytes.", nameof(salt));
        kdf.Validate();

        var pwd = PasswordToBytes(password);
        var key = new byte[KeyBytes];
        try
        {
            int rc = LibSodium.crypto_pwhash(key, (ulong)key.Length, pwd, (ulong)pwd.Length, salt,
                (ulong)kdf.Ops, (nuint)kdf.Mem, LibSodium.ArgonAlgId13);
            if (rc != 0) throw new InsufficientMemoryException("Argon2id failed (out of memory?).");
            return key;
        }
        finally
        {
            CryptographicOperations.ZeroMemory(pwd);
        }
    }

    /// <summary>XChaCha20-Poly1305: возвращает ciphertext || tag.</summary>
    public static byte[] Encrypt(byte[] plaintext, byte[] key, byte[] nonce, byte[] associatedData)
    {
        CheckKeyNonce(key, nonce);
        var ct = new byte[plaintext.Length + TagBytes];
        int rc = LibSodium.crypto_aead_xchacha20poly1305_ietf_encrypt(ct, out var len,
            plaintext, (ulong)plaintext.Length, associatedData, (ulong)associatedData.Length,
            IntPtr.Zero, nonce, key);
        if (rc != 0 || len != (ulong)ct.Length) throw new CryptographicException("Encryption failed.");
        return ct;
    }

    /// <summary>Расшифровка с проверкой тега. Возвращает null, если тег не сошёлся.</summary>
    public static byte[]? TryDecrypt(byte[] ciphertext, byte[] key, byte[] nonce, byte[] associatedData)
    {
        CheckKeyNonce(key, nonce);
        if (ciphertext.Length < TagBytes) return null;
        var pt = new byte[ciphertext.Length - TagBytes];
        int rc = LibSodium.crypto_aead_xchacha20poly1305_ietf_decrypt(pt, out var len, IntPtr.Zero,
            ciphertext, (ulong)ciphertext.Length, associatedData, (ulong)associatedData.Length, nonce, key);
        if (rc != 0 || len != (ulong)pt.Length)
        {
            CryptographicOperations.ZeroMemory(pt);
            return null;
        }
        return pt;
    }

    public static byte[] RandomBytes(int count) => RandomNumberGenerator.GetBytes(count);

    private static void CheckKeyNonce(byte[] key, byte[] nonce)
    {
        if (key.Length != KeyBytes) throw new ArgumentException($"Key must be {KeyBytes} bytes.", nameof(key));
        if (nonce.Length != NonceBytes) throw new ArgumentException($"Nonce must be {NonceBytes} bytes.", nameof(nonce));
    }
}
