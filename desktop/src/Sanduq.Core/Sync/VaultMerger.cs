using Sanduq.Core.Model;

namespace Sanduq.Core.Sync;

/// <summary>Детерминированное слияние записей двух копий (VAULT_FORMAT.md, раздел 5).</summary>
public static class VaultMerger
{
    public static IReadOnlyList<VaultEntry> Merge(IEnumerable<VaultEntry> local, IEnumerable<VaultEntry> remote)
    {
        var result = new Dictionary<string, VaultEntry>(StringComparer.Ordinal);
        foreach (var e in local.Concat(remote).Select(x => x.Normalized()))
        {
            result[e.Id] = result.TryGetValue(e.Id, out var existing) ? Pick(existing, e) : e;
        }
        return VaultData.Sorted(result.Values);
    }

    /// <summary>Выбор победителя. Коммутативен: Pick(a, b) == Pick(b, a).</summary>
    public static VaultEntry Pick(VaultEntry a, VaultEntry b)
    {
        if (a.UpdatedAt != b.UpdatedAt) return a.UpdatedAt > b.UpdatedAt ? a : b;
        if (a.Deleted != b.Deleted) return a.Deleted ? a : b;
        return string.CompareOrdinal(a.TieBreakKey, b.TieBreakKey) >= 0 ? a : b;
    }
}
