namespace Sanduq.Core.Crypto;

/// <summary>Параметры Argon2id. Mem — в байтах.</summary>
public sealed record KdfParams(int Ops, long Mem)
{
    public const int MinOps = 1, MaxOps = 10;
    public const long MinMem = 8L * 1024 * 1024, MaxMem = 1024L * 1024 * 1024;

    public static KdfParams Default { get; } = new(3, 64L * 1024 * 1024);

    public bool IsValid => Ops is >= MinOps and <= MaxOps && Mem is >= MinMem and <= MaxMem;

    public void Validate()
    {
        if (!IsValid) throw new VaultFormatException($"KDF parameters out of range: ops={Ops}, mem={Mem}.");
    }
}
