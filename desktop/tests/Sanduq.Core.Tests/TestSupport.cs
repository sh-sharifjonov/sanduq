using Sanduq.Core.Crypto;

namespace Sanduq.Core.Tests;

internal static class TestSupport
{
    /// <summary>Минимально допустимые параметры — чтобы тесты шли быстро.</summary>
    public static readonly KdfParams FastKdf = new(KdfParams.MinOps, KdfParams.MinMem);
}

/// <summary>Управляемые часы для проверки updatedAt.</summary>
internal sealed class FakeClock(long startMs) : TimeProvider
{
    public long NowMs { get; set; } = startMs;
    public override DateTimeOffset GetUtcNow() => DateTimeOffset.FromUnixTimeMilliseconds(NowMs);
}
