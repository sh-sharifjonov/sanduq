// Генерация и проверка тестовых векторов совместимости C# <-> JS.
//   dotnet run -- generate ../../test-vectors          → vault-from-csharp*.json + *.expected.json
//   dotnet run -- verify   ../../test-vectors          → все vault-from-js*.json (+ .expected.json) в каталоге
//   dotnet run -- verify   <vault.json> <expected.json> → один файл
// В expected: password — открывает файл; oldPassword (необязательно) — должен давать WrongPassword.
using System.Text.Json;
using Sanduq.Core;
using Sanduq.Core.Crypto;
using Sanduq.Core.Model;

if (args.Length < 2) { Console.Error.WriteLine("usage: generate <dir> | verify <dir> | verify <vault> <expected>"); return 2; }

var jsonOpts = new JsonSerializerOptions { WriteIndented = true, PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
    Encoder = System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping };

// Файлы, которые обязан записать crosscheck.ts: отсутствие любого — ошибка, а не тихий пропуск.
string[] requiredFromJs = ["vault-from-js.json", "vault-from-js-changed-password.json", "vault-from-js-empty.json"];

switch (args[0])
{
    case "generate":
    {
        var dir = args[1];
        Directory.CreateDirectory(dir);

        // 1. Основной: папки, теги, tombstones, юникод.
        {
            const string password = "Пароль-café-😀";   // NFC; JS откроет его в NFD-форме
            using var vault = Vault.Create(password);       // параметры по умолчанию: ops=3, mem=64 MiB
            // Папки: дерево Работа › Разработка, удалённая папка с содержимым (§4.1).
            var work = vault.Data.AddFolder("Работа");
            var dev = vault.Data.AddFolder("Разработка", work.Id);
            var old = vault.Data.AddFolder("Старое", work.Id);
            vault.Data.Add(new VaultEntry { Title = "GitHub", Username = "shuhrat", Password = "gh-p@ss\"\\", Url = "https://github.com", FolderId = dev.Id, Tags = [" Dev", "2FA", "dev"] });
            vault.Data.Add(new VaultEntry { Title = "Банк", Username = "+992 900 00 00 00", Password = "Ёжик🔐", Notes = "строка 1\nстрока 2" });
            vault.Data.Add(new VaultEntry { Title = "Старый сервер", FolderId = old.Id });
            vault.Data.DeleteFolder(old.Id);
            var gone = vault.Data.Add(new VaultEntry { Title = "Удалить меня", Password = "x" });
            vault.Data.Delete(gone.Id);
            Write(dir, "vault-from-csharp", vault, new { password, folders = vault.Data.AllFolders, entries = vault.Data.AllEntries });
        }

        // 2. Пароль сменён через ChangePassword (вместе с параметрами KDF): открывается только новым.
        {
            const string oldPassword = "старый-пароль-1";
            const string password = "новый-Ёлка-é-🔑";       // NFC; JS откроет его в NFD-форме
            using var vault = Vault.Create(oldPassword);
            var folder = vault.Data.AddFolder("Почта");
            vault.Data.Add(new VaultEntry { Title = "Mail", Username = "me@example.com", Password = "m@il", FolderId = folder.Id, Tags = ["mail"] });
            vault.ChangePassword(password, new KdfParams(2, 32L * 1024 * 1024));
            Write(dir, "vault-from-csharp-changed-password", vault,
                new { password, oldPassword, folders = vault.Data.AllFolders, entries = vault.Data.AllEntries });
        }

        // 3. Пустое хранилище: 0 записей, 0 папок.
        {
            const string password = "пусто-∅";
            using var vault = Vault.Create(password);
            Write(dir, "vault-from-csharp-empty", vault, new { password, folders = vault.Data.AllFolders, entries = vault.Data.AllEntries });
        }
        return 0;
    }
    case "verify" when args.Length == 2:
    {
        var dir = args[1];
        var missing = requiredFromJs.Where(f => !File.Exists(Path.Combine(dir, f))).ToList();
        if (missing.Count > 0) { Console.Error.WriteLine($"missing: {string.Join(", ", missing)}"); return 1; }
        var files = Directory.GetFiles(dir, "vault-from-js*.json")
            .Where(f => !f.EndsWith(".expected.json", StringComparison.Ordinal))
            .OrderBy(f => f, StringComparer.Ordinal).ToList();
        var failed = 0;
        foreach (var file in files)
            if (!Verify(file, Path.ChangeExtension(file, ".expected.json"))) failed++;
        Console.WriteLine($"{files.Count - failed}/{files.Count} files OK");
        return failed == 0 ? 0 : 1;
    }
    case "verify":
        return Verify(args[1], args[2]) ? 0 : 1;
    default:
        Console.Error.WriteLine("unknown command"); return 2;
}

void Write(string dir, string name, Vault vault, object expected)
{
    File.WriteAllText(Path.Combine(dir, name + ".json"), vault.Save());
    File.WriteAllText(Path.Combine(dir, name + ".expected.json"), JsonSerializer.Serialize(expected, jsonOpts));
    Console.WriteLine($"{name}: generated {vault.Data.AllFolders.Count} folders, {vault.Data.AllEntries.Count} entries");
}

bool Verify(string vaultPath, string expectedPath)
{
    var name = Path.GetFileName(vaultPath);
    var expected = JsonDocument.Parse(File.ReadAllText(expectedPath)).RootElement;
    var password = expected.GetProperty("password").GetString()!;
    var want = JsonSerializer.Deserialize<List<VaultEntry>>(expected.GetProperty("entries").GetRawText())!;
    var wantFolders = JsonSerializer.Deserialize<List<VaultFolder>>(expected.GetProperty("folders").GetRawText())!;
    var file = File.ReadAllText(vaultPath);

    if (expected.TryGetProperty("oldPassword", out var oldPassword))
    {
        try
        {
            using var _ = Vault.Open(file, oldPassword.GetString()!);
            Console.WriteLine($"{name}: MISMATCH — old password still opens the vault");
            return false;
        }
        catch (WrongPasswordException) { /* ожидаемо */ }
    }

    using var vault = Vault.Open(file, password);
    var got = vault.Data.AllEntries;
    var gotFolders = vault.Data.AllFolders;
    var ok = got.SequenceEqual(want) && gotFolders.SequenceEqual(wantFolders);   // VaultEntry сравнивает теги поэлементно
    Console.WriteLine(ok
        ? $"{name}: OK: {gotFolders.Count} folders, {got.Count} entries match{(expected.TryGetProperty("oldPassword", out _) ? ", old password rejected" : "")}"
        : $"{name}: MISMATCH");
    return ok;
}
