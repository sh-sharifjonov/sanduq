using System.Reflection;
using System.Runtime.InteropServices;

namespace Sanduq.Core.Crypto;

/// <summary>Минимальный P/Invoke к libsodium — только то, что нужно формату.</summary>
internal static class LibSodium
{
    private const string Lib = "libsodium";

    public const int ArgonAlgId13 = 2;          // crypto_pwhash_ALG_ARGON2ID13
    public const int KeyBytes = 32;             // crypto_aead_xchacha20poly1305_ietf_KEYBYTES
    public const int NonceBytes = 24;           // ..._NPUBBYTES
    public const int TagBytes = 16;             // ..._ABYTES
    public const int SaltBytes = 16;            // crypto_pwhash_SALTBYTES

    static LibSodium()
    {
        NativeLibrary.SetDllImportResolver(typeof(LibSodium).Assembly, Resolve);
        if (sodium_init() < 0)
            throw new InvalidOperationException("libsodium initialization failed.");
    }

    /// <summary>Вызвать до первого использования, чтобы ошибки загрузки DLL проявились сразу.</summary>
    public static void EnsureInitialized() { }

    private static IntPtr Resolve(string name, Assembly assembly, DllImportSearchPath? path)
    {
        if (name != Lib) return IntPtr.Zero;
        string[] candidates = OperatingSystem.IsWindows() ? ["libsodium"]
            : OperatingSystem.IsMacOS() ? ["libsodium", "libsodium.26.dylib", "libsodium.23.dylib"]
            : ["libsodium", "libsodium.so.26", "libsodium.so.23"];
        foreach (var c in candidates)
            if (NativeLibrary.TryLoad(c, assembly, path, out var handle))
                return handle;
        return IntPtr.Zero;
    }

    [DllImport(Lib, CallingConvention = CallingConvention.Cdecl)]
    private static extern int sodium_init();

    [DllImport(Lib, CallingConvention = CallingConvention.Cdecl)]
    public static extern int crypto_pwhash(
        byte[] output, ulong outputLength,
        byte[] password, ulong passwordLength,
        byte[] salt,
        ulong opsLimit, nuint memLimit, int alg);

    [DllImport(Lib, CallingConvention = CallingConvention.Cdecl)]
    public static extern int crypto_aead_xchacha20poly1305_ietf_encrypt(
        byte[] ciphertext, out ulong ciphertextLength,
        byte[] message, ulong messageLength,
        byte[] additionalData, ulong additionalDataLength,
        IntPtr nsec,
        byte[] nonce, byte[] key);

    [DllImport(Lib, CallingConvention = CallingConvention.Cdecl)]
    public static extern int crypto_aead_xchacha20poly1305_ietf_decrypt(
        byte[] message, out ulong messageLength,
        IntPtr nsec,
        byte[] ciphertext, ulong ciphertextLength,
        byte[] additionalData, ulong additionalDataLength,
        byte[] nonce, byte[] key);
}
