using System.Security.Cryptography;
using Sanduq.Core.Crypto;
using Sanduq.Core.Format;
using Sanduq.Core.Model;
using Sanduq.Core.Sync;

namespace Sanduq.Core;

/// <summary>Результат <see cref="Vault.TryMergeFrom"/>.</summary>
public enum MergeOutcome
{
    /// <summary>Удалённый файл слит в текущее состояние без пароля.</summary>
    Merged,
    /// <summary>
    /// Ключ в удалённом файле обёрнут неизвестным паролем (пароль сменили на другом устройстве
    /// или это другое хранилище). Ничего не изменено: нужен <see cref="Vault.MergeFrom"/> с паролем.
    /// </summary>
    PasswordChangedElsewhere,
}

/// <summary>
/// Открытое (разблокированное) хранилище. Держит vault key в памяти до Dispose/Lock.
/// Типичный цикл: Create/Open → правки через Data → Save → (при конфликте) MergeFrom → Save.
/// </summary>
public sealed class Vault : IDisposable
{
    private byte[] _vaultKey;
    private VaultEnvelope _envelope;   // заголовок + обёрнутый ключ; data пересоздаётся в Save
    // Прежние заголовки этого экземпляра (до ChangePassword / MergeFrom): файл с таким заголовком —
    // наша же более старая версия, его можно слить без пароля, сохранив текущий заголовок.
    private readonly List<VaultEnvelope> _previousEnvelopes = [];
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

        try { return new Vault(vaultKey, envelope, DecryptData(envelope, vaultKey, clock), clock); }
        catch { CryptographicOperations.ZeroMemory(vaultKey); throw; }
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
        if (!SameKey(remote._envelope, _envelope)) _previousEnvelopes.Add(_envelope);
        _envelope = remote._envelope;
    }

    /// <summary>
    /// Слить удалённую версию без пароля (SYNC.md). Если kdf+key удалённого файла совпадают с текущими
    /// или с прежними заголовками этого хранилища (пароль сменили здесь и ещё не загрузили) — data
    /// расшифровывается ключом из памяти, текущий заголовок сохраняется. Иначе — ничего не меняет и
    /// возвращает <see cref="MergeOutcome.PasswordChangedElsewhere"/>.
    /// Бросает <see cref="VaultFormatException"/>, если файл не по формату или data повреждена.
    /// </summary>
    public MergeOutcome TryMergeFrom(string remoteJson)
    {
        ThrowIfLocked();
        var remote = VaultEnvelope.Parse(remoteJson);
        if (!SameKey(remote, _envelope) && !_previousEnvelopes.Any(p => SameKey(remote, p)))
            return MergeOutcome.PasswordChangedElsewhere;

        var remoteData = DecryptData(remote, _vaultKey, _clock);
        Data.ReplaceAll(VaultMerger.Merge(Data.AllEntries, remoteData.AllEntries),
            VaultMerger.MergeFolders(Data.AllFolders, remoteData.AllFolders));
        return MergeOutcome.Merged;
    }

    /// <summary>Сменить мастер-пароль: новый salt/KEK, тот же vault key. После — Save().</summary>
    public void ChangePassword(string newMasterPassword, KdfParams? kdf = null)
    {
        ThrowIfLocked();
        _previousEnvelopes.Add(_envelope);
        _envelope = WrapKey(_vaultKey, newMasterPassword, kdf ?? _envelope.KdfParams);
    }

    /// <summary>Версия формата локального секрета (<see cref="SealLocalSecret"/>).</summary>
    public const byte LocalSecretVersion = 1;

    /// <summary>
    /// Зашифровать небольшой локальный секрет vault key — запасной <c>ISecretStore</c>, когда у ОС нет
    /// хранилища секретов (SECURITY.md §4.1). Результат: <c>0x01 || nonce(24) || ct||tag</c>,
    /// XChaCha20-Poly1305, AAD = <c>"sanduq/local-secret/1/{purpose}"</c> (ASCII). AAD не зависит от
    /// заголовка KDF: секрет переживает смену мастер-пароля (vault key тот же). Вызывающий затирает
    /// <paramref name="plaintext"/> сам.
    /// </summary>
    /// <param name="purpose">Назначение: <c>[a-z0-9-]</c>, 1–64 символа (например <c>google-token</c>).</param>
    public byte[] SealLocalSecret(byte[] plaintext, string purpose)
    {
        ArgumentNullException.ThrowIfNull(plaintext);
        ThrowIfLocked();
        var aad = LocalSecretAad(purpose);
        var nonce = VaultCrypto.RandomBytes(VaultCrypto.NonceBytes);
        var ct = VaultCrypto.Encrypt(plaintext, _vaultKey, nonce, aad);
        var result = new byte[1 + nonce.Length + ct.Length];
        result[0] = LocalSecretVersion;
        nonce.CopyTo(result, 1);
        ct.CopyTo(result, 1 + nonce.Length);
        return result;
    }

    /// <summary>
    /// Расшифровать результат <see cref="SealLocalSecret"/>. <c>null</c> — другой vault key, другое
    /// назначение, неизвестная версия или повреждённые данные. Вызывающий затирает результат.
    /// </summary>
    public byte[]? TryOpenLocalSecret(byte[] sealedSecret, string purpose)
    {
        ArgumentNullException.ThrowIfNull(sealedSecret);
        ThrowIfLocked();
        var aad = LocalSecretAad(purpose);
        const int headerBytes = 1 + VaultCrypto.NonceBytes;
        if (sealedSecret.Length < headerBytes + VaultCrypto.TagBytes || sealedSecret[0] != LocalSecretVersion)
            return null;
        var nonce = sealedSecret.AsSpan(1, VaultCrypto.NonceBytes).ToArray();
        var ct = sealedSecret.AsSpan(headerBytes).ToArray();
        return VaultCrypto.TryDecrypt(ct, _vaultKey, nonce, aad);
    }

    private static byte[] LocalSecretAad(string purpose)
    {
        ArgumentNullException.ThrowIfNull(purpose);
        if (purpose.Length is 0 or > 64 || !purpose.All(c => c is (>= 'a' and <= 'z') or (>= '0' and <= '9') or '-'))
            throw new ArgumentException("Purpose must be 1-64 chars of [a-z0-9-].", nameof(purpose));
        return System.Text.Encoding.ASCII.GetBytes("sanduq/local-secret/1/" + purpose);
    }

    /// <summary>Затереть ключ в памяти. Данные (Data) тоже нужно отпустить вызывающему.</summary>
    public void Lock()
    {
        CryptographicOperations.ZeroMemory(_vaultKey);
        _vaultKey = [];
        _previousEnvelopes.Clear();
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

    /// <summary>Тот же заголовок KDF и тот же обёрнутый ключ (данные не секретные — обычное сравнение).</summary>
    private static bool SameKey(VaultEnvelope a, VaultEnvelope b) =>
        a.Kdf.Alg == b.Kdf.Alg && a.Kdf.Ops == b.Kdf.Ops && a.Kdf.Mem == b.Kdf.Mem && a.Kdf.Salt == b.Kdf.Salt
        && a.Key.Nonce == b.Key.Nonce && a.Key.Ct == b.Key.Ct;

    private void ThrowIfLocked()
    {
        if (IsLocked) throw new InvalidOperationException("Vault is locked.");
    }
}
