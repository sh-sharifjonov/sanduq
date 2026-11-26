using Sanduq.Core.Model;

namespace Sanduq.Core.Sync;

/// <summary>
/// Детерминированное слияние двух копий (VAULT_FORMAT.md, раздел 5). Папки и записи сливаются
/// независимо; висячие ссылки и циклы не «чинятся» — их разрешает <see cref="FolderResolver"/> при чтении.
/// </summary>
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

    public static IReadOnlyList<VaultFolder> MergeFolders(IEnumerable<VaultFolder> local, IEnumerable<VaultFolder> remote)
    {
        var result = new Dictionary<string, VaultFolder>(StringComparer.Ordinal);
        foreach (var f in local.Concat(remote).Select(x => x.Normalized()))
        {
            result[f.Id] = result.TryGetValue(f.Id, out var existing) ? Pick(existing, f) : f;
        }
        return VaultData.Sorted(result.Values);
    }

    /// <summary>Выбор победителя (§5.1). Коммутативен: Pick(a, b) == Pick(b, a).</summary>
    public static VaultEntry Pick(VaultEntry a, VaultEntry b)
    {
        if (a.UpdatedAt != b.UpdatedAt) return a.UpdatedAt > b.UpdatedAt ? a : b;
        if (a.Deleted != b.Deleted) return a.Deleted ? a : b;
        return string.CompareOrdinal(a.TieBreakKey, b.TieBreakKey) >= 0 ? a : b;
    }

    /// <summary>Выбор победителя для папок (§5.2): те же правила, ключ ничьей — name + parentId.</summary>
    public static VaultFolder Pick(VaultFolder a, VaultFolder b)
    {
        if (a.UpdatedAt != b.UpdatedAt) return a.UpdatedAt > b.UpdatedAt ? a : b;
        if (a.Deleted != b.Deleted) return a.Deleted ? a : b;
        return string.CompareOrdinal(a.TieBreakKey, b.TieBreakKey) >= 0 ? a : b;
    }
}
