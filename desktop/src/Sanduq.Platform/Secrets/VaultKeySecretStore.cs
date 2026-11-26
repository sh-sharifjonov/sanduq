using System.Buffers.Binary;
using System.Security.Cryptography;
using System.Text;
using Sanduq.Core;

namespace Sanduq.Platform.Secrets;

/// <summary>
/// Запасной <see cref="ISecretStore"/> (Linux без Secret Service): все секреты в одном файле
/// <c>DataDir/google-token.bin</c>, зашифрованном vault key через <see cref="Vault.SealLocalSecret"/>
/// (назначение <see cref="Purpose"/>; формат — SECURITY.md §4.1). Доступен только после разблокировки:
/// иначе <see cref="SecretStoreLockedException"/>. Файл, который текущий vault key не расшифровывает
/// (другое хранилище, порча), считается пустым: <see cref="GetAsync"/> → <c>null</c>, запись его заменяет.
/// </summary>
public sealed class VaultKeySecretStore : ISecretStore
{
    public const string FileName = "google-token.bin";
    public const string Purpose = "google-token";

    private readonly PrivateFileSystem _files;
    private readonly string _path;
    private readonly Func<Vault?> _unlockedVault;
    private readonly SemaphoreSlim _gate = new(1, 1);

    /// <param name="unlockedVault">Текущее открытое хранилище или <c>null</c>.</param>
    public VaultKeySecretStore(PrivateFileSystem files, IAppPaths paths, Func<Vault?> unlockedVault)
    {
        _files = files;
        _path = Path.Combine(paths.DataDir, FileName);
        _unlockedVault = unlockedVault;
    }

    public bool IsOsBacked => false;

    public string FilePath => _path;

    public async Task SetAsync(string key, byte[] secret)
    {
        SecretKey.Validate(key);
        ArgumentNullException.ThrowIfNull(secret);
        await _gate.WaitAsync().ConfigureAwait(false);
        try
        {
            var vault = RequireVault();
            var map = ReadMap(vault);
            try
            {
                if (map.Remove(key, out var old)) CryptographicOperations.ZeroMemory(old);
                map[key] = (byte[])secret.Clone();
                WriteMap(vault, map);
            }
            finally { Clear(map); }
        }
        finally { _gate.Release(); }
    }

    public async Task<byte[]?> GetAsync(string key)
    {
        SecretKey.Validate(key);
        await _gate.WaitAsync().ConfigureAwait(false);
        try
        {
            var map = ReadMap(RequireVault());
            try { return map.TryGetValue(key, out var value) ? (byte[])value.Clone() : null; }
            finally { Clear(map); }
        }
        finally { _gate.Release(); }
    }

    public async Task DeleteAsync(string key)
    {
        SecretKey.Validate(key);
        await _gate.WaitAsync().ConfigureAwait(false);
        try
        {
            var vault = RequireVault();
            var map = ReadMap(vault);
            try
            {
                if (!map.Remove(key, out var old)) return;
                CryptographicOperations.ZeroMemory(old);
                if (map.Count == 0) _files.DeleteIfExists(_path);
                else WriteMap(vault, map);
            }
            finally { Clear(map); }
        }
        finally { _gate.Release(); }
    }

    private Vault RequireVault()
    {
        var vault = _unlockedVault();
        if (vault is null || vault.IsLocked) throw new SecretStoreLockedException();
        return vault;
    }

    private Dictionary<string, byte[]> ReadMap(Vault vault)
    {
        var sealedBytes = _files.ReadAllBytesOrNull(_path);
        if (sealedBytes is null) return new(StringComparer.Ordinal);
        var plain = vault.TryOpenLocalSecret(sealedBytes, Purpose);
        if (plain is null) return new(StringComparer.Ordinal);
        try { return Decode(plain) ?? new(StringComparer.Ordinal); }
        finally { CryptographicOperations.ZeroMemory(plain); }
    }

    private void WriteMap(Vault vault, Dictionary<string, byte[]> map)
    {
        var plain = Encode(map);
        try { _files.WriteAllBytesAtomic(_path, vault.SealLocalSecret(plain, Purpose)); }
        finally { CryptographicOperations.ZeroMemory(plain); }
    }

    private static void Clear(Dictionary<string, byte[]> map)
    {
        foreach (var value in map.Values) CryptographicOperations.ZeroMemory(value);
        map.Clear();
    }

    // Открытый текст (SECURITY.md §4.1): последовательность записей
    // u16 LE длина ключа · ключ UTF-8 · u32 LE длина значения · значение. Ключи — по порядку Ordinal.
    internal static byte[] Encode(Dictionary<string, byte[]> map)
    {
        var keys = map.Keys.Order(StringComparer.Ordinal).Select(k => (k, Encoding.UTF8.GetBytes(k))).ToList();
        var size = keys.Sum(k => 2 + k.Item2.Length + 4 + map[k.k].Length);
        var result = new byte[size];
        var span = result.AsSpan();
        foreach (var (key, keyBytes) in keys)
        {
            var value = map[key];
            BinaryPrimitives.WriteUInt16LittleEndian(span, (ushort)keyBytes.Length);
            keyBytes.CopyTo(span[2..]);
            span = span[(2 + keyBytes.Length)..];
            BinaryPrimitives.WriteUInt32LittleEndian(span, (uint)value.Length);
            value.CopyTo(span[4..]);
            span = span[(4 + value.Length)..];
        }
        return result;
    }

    /// <summary><c>null</c> — структура повреждена (тогда файл считается пустым).</summary>
    internal static Dictionary<string, byte[]>? Decode(ReadOnlySpan<byte> plain)
    {
        var map = new Dictionary<string, byte[]>(StringComparer.Ordinal);
        while (!plain.IsEmpty)
        {
            if (plain.Length < 2) return Fail(map);
            int keyLen = BinaryPrimitives.ReadUInt16LittleEndian(plain);
            if (plain.Length < 2 + keyLen + 4) return Fail(map);
            var key = Encoding.UTF8.GetString(plain.Slice(2, keyLen));
            plain = plain[(2 + keyLen)..];
            var valueLen = BinaryPrimitives.ReadUInt32LittleEndian(plain);
            if (valueLen > (uint)(plain.Length - 4)) return Fail(map);
            map[key] = plain.Slice(4, (int)valueLen).ToArray();
            plain = plain[(4 + (int)valueLen)..];
        }
        return map;
    }

    private static Dictionary<string, byte[]>? Fail(Dictionary<string, byte[]> map)
    {
        Clear(map);
        return null;
    }
}
