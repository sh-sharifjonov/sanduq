using System.Security.Cryptography;
using Sanduq.Core.Crypto;
using Sanduq.Core.Format;
using Sanduq.Core.Model;
using Sanduq.Core.Sync;

namespace Sanduq.Core;

/// <summary>
/// Открытое (разблокированное) хранилище. Держит vault key в памяти до Dispose/Lock.
/// Типичный цикл: Create/Open → правки через Data → Save → (при конфликте) MergeFrom → Save.
/// </summary>
public sealed class Vault : IDisposable
{
    private byte[] _vaultKey;
    private VaultEnvelope _envelope;   // заголовок + обёрнутый ключ; data пересоздаётся в Save
    private readonly TimeProvider _clock;

    public VaultData Data { get; private set; }
    public bool IsLocked => _vaultKey.Length == 0;

    private Vault(byte[] vaultKey, VaultEnvelope envelope, VaultData data, TimeProvider clock)
    {
        _vaultKey = vaultKey;
        _envelope = envelope;
        Data = data;
        _clock = clock;
    }

    /// <summary>Создать новое пустое хранилище.</summary>
    public static Vault Create(string masterPassword, KdfParams? kdf = null, TimeProvider? clock = null)
    {
        LibSodium.EnsureInitialized();
        clock ??= TimeProvider.System;
        var vaultKey = VaultCrypto.RandomBytes(VaultCrypto.KeyBytes);
        var envelope = WrapKey(vaultKey, masterPassword, kdf ?? KdfParams.Default);
        return new Vault(vaultKey, envelope, new VaultData(clock), clock);
    }

    /// <summary>Открыть файл. Бросает WrongPasswordException / VaultFormatException.</summary>
    public static Vault Open(string json, string masterPassword, TimeProvider? clock = null)
    {
        LibSodium.EnsureInitialized();
        clock ??= TimeProvider.System;
        var envelope = VaultEnvelope.Parse(json);

        var kek = VaultCrypto.DeriveKey(masterPassword, VaultEnvelope.Decode(envelope.Kdf.Salt), envelope.KdfParams);
        byte[]? vaultKey;
        try
        {
            vaultKey = VaultCrypto.TryDecrypt(VaultEnvelope.Decode(envelope.Key.Ct), kek,
                VaultEnvelope.Decode(envelope.Key.Nonce), envelope.KeyAad);
        }
        finally { CryptographicOperations.ZeroMemory(kek); }

        if (vaultKey is null) throw new WrongPasswordException();

        var data = DecryptData(envelope, vaultKey, clock);
        return new Vault(vaultKey, envelope, data, clock);
    }

    /// <summary>Зашифровать текущее состояние в JSON-файл. Каждый вызов — новый nonce.</summary>
    public string Save()
    {
        ThrowIfLocked();
        var plain = Data.ToUtf8Json();
        try
        {
            var nonce = VaultCrypto.RandomBytes(VaultCrypto.NonceBytes);
            var ct = VaultCrypto.Encrypt(plain, _vaultKey, nonce, _envelope.DataAad);
            _envelope.Data = new VaultEnvelope.CipherSection
            {
                Nonce = VaultEnvelope.Encode(nonce), Ct = VaultEnvelope.Encode(ct),
            };
            return _envelope.ToJson();
        }
        finally { CryptographicOperations.ZeroMemory(plain); }
    }

    /// <summary>
    /// Слить с удалённой версией файла (тот же vault key). Удалённый файл может иметь другой
    /// заголовок, если пароль сменили на другом устройстве — тогда берём его заголовок.
    /// </summary>
    public void MergeFrom(string remoteJson, string masterPassword)
    {
        ThrowIfLocked();
        using var remote = Open(remoteJson, masterPassword, _clock);
        if (!CryptographicOperations.FixedTimeEquals(remote._vaultKey, _vaultKey))
            throw new VaultException("Remote file belongs to a different vault.");

        var entries = VaultMerger.Merge(Data.AllEntries, remote.Data.AllEntries);
        var folders = VaultMerger.MergeFolders(Data.AllFolders, remote.Data.AllFolders);
        Data.ReplaceAll(entries, folders);
        _envelope = remote._envelope;
    }

    /// <summary>Сменить мастер-пароль: новый salt/KEK, тот же vault key. После — Save().</summary>
    public void ChangePassword(string newMasterPassword, KdfParams? kdf = null)
    {
        ThrowIfLocked();
        _envelope = WrapKey(_vaultKey, newMasterPassword, kdf ?? _envelope.KdfParams);
    }

    /// <summary>Затереть ключ в памяти. Данные (Data) тоже нужно отпустить вызывающему.</summary>
    public void Lock()
    {
        CryptographicOperations.ZeroMemory(_vaultKey);
        _vaultKey = [];
        Data = new VaultData(_clock);
    }

    public void Dispose() => Lock();

    // ---- helpers ----

    private static VaultEnvelope WrapKey(byte[] vaultKey, string password, KdfParams kdf)
    {
        kdf.Validate();
        var salt = VaultCrypto.RandomBytes(VaultCrypto.SaltBytes);
        var envelope = new VaultEnvelope
        {
            Kdf = new VaultEnvelope.KdfSection { Ops = kdf.Ops, Mem = kdf.Mem, Salt = VaultEnvelope.Encode(salt) },
        };
        var kek = VaultCrypto.DeriveKey(password, salt, kdf);
        try
        {
            var nonce = VaultCrypto.RandomBytes(VaultCrypto.NonceBytes);
            var wrapped = VaultCrypto.Encrypt(vaultKey, kek, nonce, envelope.KeyAad);
            envelope.Key = new VaultEnvelope.CipherSection
            {
                Nonce = VaultEnvelope.Encode(nonce), Ct = VaultEnvelope.Encode(wrapped),
            };
            return envelope;
        }
        finally { CryptographicOperations.ZeroMemory(kek); }
    }

    private static VaultData DecryptData(VaultEnvelope envelope, byte[] vaultKey, TimeProvider clock)
    {
        var plain = VaultCrypto.TryDecrypt(VaultEnvelope.Decode(envelope.Data.Ct), vaultKey,
            VaultEnvelope.Decode(envelope.Data.Nonce), envelope.DataAad)
            ?? throw new VaultFormatException("Vault data is corrupted or was tampered with.");
        try { return VaultData.FromUtf8Json(plain, clock); }
        finally { CryptographicOperations.ZeroMemory(plain); }
    }

    private void ThrowIfLocked()
    {
        if (IsLocked) throw new InvalidOperationException("Vault is locked.");
    }
}
