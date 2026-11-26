using System.Runtime.InteropServices;
using System.Runtime.Versioning;
using System.Text;

namespace Sanduq.Platform.Secrets;

/// <summary>
/// macOS: Keychain, generic password (P/Invoke <c>Security.framework</c>) в связке по умолчанию
/// (login keychain). Service = <see cref="Service"/>, account = ключ секрета.
/// Используется классический API <c>SecKeychain*GenericPassword</c>: он помечен устаревшим, но работает
/// во всех поддерживаемых macOS (12+) и не требует сборки CFDictionary для <c>SecItem*</c>.
/// </summary>
[SupportedOSPlatform("macos")]
public sealed class KeychainSecretStore(string service = KeychainSecretStore.DefaultService) : ISecretStore
{
    public const string DefaultService = "Sanduq";

    private readonly byte[] _service = Encoding.UTF8.GetBytes(service);
    private readonly SemaphoreSlim _gate = new(1, 1);

    public string Service => service;
    public bool IsOsBacked => true;

    public async Task SetAsync(string key, byte[] secret)
    {
        SecretKey.Validate(key);
        ArgumentNullException.ThrowIfNull(secret);
        var account = Encoding.UTF8.GetBytes(key);
        await _gate.WaitAsync().ConfigureAwait(false);
        try
        {
            int rc = Native.SecKeychainFindGenericPassword(IntPtr.Zero, (uint)_service.Length, _service,
                (uint)account.Length, account, IntPtr.Zero, IntPtr.Zero, out var item);
            if (rc == Native.ErrSecSuccess)
            {
                try { Check(Native.SecKeychainItemModifyAttributesAndData(item, IntPtr.Zero, (uint)secret.Length, secret), "update"); }
                finally { Native.CFRelease(item); }
            }
            else if (rc == Native.ErrSecItemNotFound)
            {
                Check(Native.SecKeychainAddGenericPassword(IntPtr.Zero, (uint)_service.Length, _service,
                    (uint)account.Length, account, (uint)secret.Length, secret, IntPtr.Zero), "add");
            }
            else Check(rc, "find");
        }
        finally { _gate.Release(); }
    }

    public async Task<byte[]?> GetAsync(string key)
    {
        SecretKey.Validate(key);
        var account = Encoding.UTF8.GetBytes(key);
        await _gate.WaitAsync().ConfigureAwait(false);
        try
        {
            int rc = Native.SecKeychainFindGenericPasswordData(IntPtr.Zero, (uint)_service.Length, _service,
                (uint)account.Length, account, out var length, out var data, IntPtr.Zero);
            if (rc == Native.ErrSecItemNotFound) return null;
            Check(rc, "read");
            try
            {
                var result = new byte[length];
                Marshal.Copy(data, result, 0, (int)length);
                if (length > 0) Marshal.Copy(new byte[length], 0, data, (int)length);   // затереть копию Security.framework
                return result;
            }
            finally { Native.SecKeychainItemFreeContent(IntPtr.Zero, data); }
        }
        finally { _gate.Release(); }
    }

    public async Task DeleteAsync(string key)
    {
        SecretKey.Validate(key);
        var account = Encoding.UTF8.GetBytes(key);
        await _gate.WaitAsync().ConfigureAwait(false);
        try
        {
            int rc = Native.SecKeychainFindGenericPassword(IntPtr.Zero, (uint)_service.Length, _service,
                (uint)account.Length, account, IntPtr.Zero, IntPtr.Zero, out var item);
            if (rc == Native.ErrSecItemNotFound) return;
            Check(rc, "find");
            try { Check(Native.SecKeychainItemDelete(item), "delete"); }
            finally { Native.CFRelease(item); }
        }
        finally { _gate.Release(); }
    }

    private static void Check(int status, string operation)
    {
        if (status != Native.ErrSecSuccess)
            throw new SecretStoreException($"Keychain {operation} failed (OSStatus {status}).");
    }

    private static class Native
    {
        private const string Security = "/System/Library/Frameworks/Security.framework/Security";
        private const string CoreFoundation = "/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation";

        public const int ErrSecSuccess = 0;
        public const int ErrSecItemNotFound = -25300;

        [DllImport(Security)]
        public static extern int SecKeychainAddGenericPassword(IntPtr keychain,
            uint serviceNameLength, byte[] serviceName, uint accountNameLength, byte[] accountName,
            uint passwordLength, byte[] passwordData, IntPtr itemRef);

        /// <summary>Поиск элемента без чтения пароля (passwordLength/passwordData = NULL).</summary>
        [DllImport(Security)]
        public static extern int SecKeychainFindGenericPassword(IntPtr keychainOrArray,
            uint serviceNameLength, byte[] serviceName, uint accountNameLength, byte[] accountName,
            IntPtr passwordLength, IntPtr passwordData, out IntPtr itemRef);

        /// <summary>Чтение пароля без ссылки на элемент (itemRef = NULL).</summary>
        [DllImport(Security, EntryPoint = "SecKeychainFindGenericPassword")]
        public static extern int SecKeychainFindGenericPasswordData(IntPtr keychainOrArray,
            uint serviceNameLength, byte[] serviceName, uint accountNameLength, byte[] accountName,
            out uint passwordLength, out IntPtr passwordData, IntPtr itemRef);

        [DllImport(Security)]
        public static extern int SecKeychainItemModifyAttributesAndData(IntPtr itemRef, IntPtr attrList,
            uint length, byte[] data);

        [DllImport(Security)]
        public static extern int SecKeychainItemDelete(IntPtr itemRef);

        [DllImport(Security)]
        public static extern int SecKeychainItemFreeContent(IntPtr attrList, IntPtr data);

        [DllImport(CoreFoundation)]
        public static extern void CFRelease(IntPtr cf);
    }
}
