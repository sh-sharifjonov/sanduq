namespace Sanduq.Core.Model;

/// <summary>
/// Эффективное расположение папок и записей (VAULT_FORMAT.md, §4.1). Чистая функция: в файл ничего
/// не пишет, висячие ссылки и циклы разрешает при чтении. Та же логика — <c>resolveFolders</c> в sanduq.ts.
/// </summary>
public static class FolderResolver
{
    public const int MaxDepth = 8;

    public static ResolvedFolders Resolve(IEnumerable<VaultFolder> folders)
    {
        var all = new Dictionary<string, VaultFolder>(StringComparer.Ordinal);
        foreach (var f in folders.Select(x => x.Normalized())) all[f.Id] = f;

        string FirstLive(string start) => FirstLiveFolder(all, start);

        var live = all.Values.Where(f => !f.Deleted).Select(f => f.Id)
            .OrderBy(id => id, StringComparer.Ordinal).ToList();

        // Правило 1: первый живой предок (может оказаться самой папкой — это цикл длины 1).
        var parent = new Dictionary<string, string>(StringComparer.Ordinal);
        foreach (var id in live) parent[id] = FirstLive(all[id].ParentId);

        // Правило 2: в каждом цикле папка с наименьшим id становится корневой.
        var state = new Dictionary<string, int>(StringComparer.Ordinal);   // 1 — на текущем пути, 2 — готово
        foreach (var start in live)
        {
            var path = new List<string>();
            var cur = start;
            while (cur != "" && !state.ContainsKey(cur))
            {
                state[cur] = 1;
                path.Add(cur);
                cur = parent[cur];
            }
            if (cur != "" && state[cur] == 1)
            {
                var cycle = path.Skip(path.IndexOf(cur));
                parent[cycle.Min(StringComparer.Ordinal)!] = "";
            }
            foreach (var p in path) state[p] = 2;
        }

        // Правило 3: глубже MaxDepth — на последнем уровне, под предком уровня MaxDepth - 1.
        var rawDepth = new Dictionary<string, int>(StringComparer.Ordinal);
        int DepthOf(string id)
        {
            var chain = new List<string>();
            var cur = id;
            while (cur != "" && !rawDepth.ContainsKey(cur)) { chain.Add(cur); cur = parent[cur]; }
            var d = cur == "" ? 0 : rawDepth[cur];
            for (var i = chain.Count - 1; i >= 0; i--) rawDepth[chain[i]] = ++d;
            return rawDepth[id];
        }

        var effectiveParent = new Dictionary<string, string>(StringComparer.Ordinal);
        var depth = new Dictionary<string, int>(StringComparer.Ordinal);
        foreach (var id in live)
        {
            var d = DepthOf(id);
            if (d <= MaxDepth) { effectiveParent[id] = parent[id]; depth[id] = d; continue; }
            var anc = id;
            for (var i = 0; i < d - (MaxDepth - 1); i++) anc = parent[anc];
            effectiveParent[id] = anc;
            depth[id] = MaxDepth;
        }

        return new ResolvedFolders(all, effectiveParent, depth);
    }

    /// <summary>Правило 1/4: от <paramref name="start"/> вверх до первой живой папки; иначе "" (корень).</summary>
    internal static string FirstLiveFolder(IReadOnlyDictionary<string, VaultFolder> all, string start)
    {
        var seen = new HashSet<string>(StringComparer.Ordinal);
        var cur = (start ?? "").ToLowerInvariant();
        while (cur != "")
        {
            if (!all.TryGetValue(cur, out var f)) return "";
            if (!f.Deleted) return cur;
            if (!seen.Add(cur)) return "";   // цикл из удалённых папок
            cur = f.ParentId;
        }
        return "";
    }
}

/// <summary>Результат <see cref="FolderResolver.Resolve"/>.</summary>
public sealed class ResolvedFolders
{
    private readonly IReadOnlyDictionary<string, VaultFolder> _all;

    internal ResolvedFolders(IReadOnlyDictionary<string, VaultFolder> all,
        IReadOnlyDictionary<string, string> parents, IReadOnlyDictionary<string, int> depths)
    {
        _all = all;
        Parents = parents;
        Depths = depths;
    }

    /// <summary>Живая папка → эффективный родитель ("" — корень).</summary>
    public IReadOnlyDictionary<string, string> Parents { get; }

    /// <summary>Живая папка → уровень (1..MaxDepth).</summary>
    public IReadOnlyDictionary<string, int> Depths { get; }

    public bool IsLive(string? id) => id is not null && Parents.ContainsKey(id.ToLowerInvariant());

    /// <summary>Эффективная папка записи по её <c>folderId</c> (правило 4): живая папка или "".</summary>
    public string FolderOf(string? folderId) => FolderResolver.FirstLiveFolder(_all, folderId ?? "");

    /// <summary>Цепочка живых папок от корня до <paramref name="folderId"/> (эффективной) включительно.</summary>
    public IReadOnlyList<string> PathOf(string? folderId)
    {
        var path = new List<string>();
        for (var cur = FolderOf(folderId); cur != ""; cur = Parents[cur]) path.Add(cur);
        path.Reverse();
        return path;
    }

    /// <summary><paramref name="id"/> равна <paramref name="ancestorId"/> или лежит в её поддереве.</summary>
    public bool IsSelfOrDescendant(string id, string ancestorId)
    {
        for (var cur = id; cur != ""; cur = Parents[cur])
            if (cur == ancestorId) return true;
        return false;
    }
}
