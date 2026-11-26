using System.Globalization;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using Sanduq.Core.Crypto;

namespace Sanduq.Core.Format;

/// <summary>Внешний JSON-конверт файла (VAULT_FORMAT.md, раздел 3).</summary>
public sealed class VaultEnvelope
{
    public const string FormatName = "sanduq";
    public const int CurrentVersion = 1;
    public const string KdfAlg = "argon2id13";

    [JsonPropertyName("format")] public string Format { get; set; } = FormatName;
    [JsonPropertyName("version")] public int Version { get; set; } = CurrentVersion;
    [JsonPropertyName("kdf")] public KdfSection Kdf { get; set; } = new();
    [JsonPropertyName("key")] public CipherSection Key { get; set; } = new();
    [JsonPropertyName("data")] public CipherSection Data { get; set; } = new();

    public sealed class KdfSection
    {
        [JsonPropertyName("alg")] public string Alg { get; set; } = KdfAlg;
        [JsonPropertyName("ops")] public int Ops { get; set; }
        [JsonPropertyName("mem")] public long Mem { get; set; }
        [JsonPropertyName("salt")] public string Salt { get; set; } = "";
    }

    public sealed class CipherSection
    {
        [JsonPropertyName("nonce")] public string Nonce { get; set; } = "";
        [JsonPropertyName("ct")] public string Ct { get; set; } = "";
    }

    /// <summary>"sanduq/1/argon2id13/{ops}/{mem}/{salt}"</summary>
    public string Header => string.Create(CultureInfo.InvariantCulture,
        $"{FormatName}/{Version}/{Kdf.Alg}/{Kdf.Ops}/{Kdf.Mem}/{Kdf.Salt}");

    public byte[] KeyAad => Encoding.ASCII.GetBytes(Header + "/key");
    public byte[] DataAad => Encoding.ASCII.GetBytes(Header + "/data");

    public KdfParams KdfParams => new(Kdf.Ops, Kdf.Mem);

    private static readonly JsonSerializerOptions JsonOptions = new()
    {
        WriteIndented = true,
        Encoder = System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping,
    };

    public string ToJson() => JsonSerializer.Serialize(this, JsonOptions);

    public static VaultEnvelope Parse(string json)
    {
        VaultEnvelope? env;
        try { env = JsonSerializer.Deserialize<VaultEnvelope>(json); }
        catch (JsonException e) { throw new VaultFormatException($"Invalid JSON: {e.Message}"); }
        if (env is null) throw new VaultFormatException("Empty document.");
        env.Validate();
        return env;
    }

    /// <summary>Обязательные проверки из раздела 3 спецификации.</summary>
    public void Validate()
    {
        if (Format != FormatName) throw new VaultFormatException("Not a sanduq file.");
        if (Version != CurrentVersion) throw new VaultFormatException($"Unsupported version {Version}.");
        if (Kdf is null || Key is null || Data is null) throw new VaultFormatException("Missing sections.");
        if (Kdf.Alg != KdfAlg) throw new VaultFormatException($"Unsupported KDF '{Kdf.Alg}'.");
        KdfParams.Validate();
        if (Decode(Kdf.Salt).Length != VaultCrypto.SaltBytes) throw new VaultFormatException("Bad salt length.");
        if (Decode(Key.Nonce).Length != VaultCrypto.NonceBytes) throw new VaultFormatException("Bad key nonce.");
        if (Decode(Key.Ct).Length != VaultCrypto.KeyBytes + VaultCrypto.TagBytes) throw new VaultFormatException("Bad wrapped key.");
        if (Decode(Data.Nonce).Length != VaultCrypto.NonceBytes) throw new VaultFormatException("Bad data nonce.");
        if (Decode(Data.Ct).Length < VaultCrypto.TagBytes) throw new VaultFormatException("Bad data ciphertext.");
    }

    public static string Encode(byte[] bytes) => Convert.ToBase64String(bytes);

    public static byte[] Decode(string? b64)
    {
        try { return Convert.FromBase64String(b64 ?? ""); }
        catch (FormatException) { throw new VaultFormatException("Invalid base64."); }
    }
}
