// Генерация и проверка тестовых векторов совместимости C# <-> JS.
//   dotnet run -- generate ../../test-vectors          → vault-from-csharp.json + expected
//   dotnet run -- verify   ../../test-vectors/vault-from-js.json ../../test-vectors/vault-from-js.expected.json
using System.Text.Json;
using Sanduq.Core;
using Sanduq.Core.Model;

if (args.Length < 2) { Console.Error.WriteLine("usage: generate <dir> | verify <vault> <expected>"); return 2; }

var jsonOpts = new JsonSerializerOptions { WriteIndented = true, PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
    Encoder = System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping };

switch (args[0])
{
    case "generate":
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

        Directory.CreateDirectory(args[1]);
        File.WriteAllText(Path.Combine(args[1], "vault-from-csharp.json"), vault.Save());
        File.WriteAllText(Path.Combine(args[1], "vault-from-csharp.expected.json"),
            JsonSerializer.Serialize(new { password, folders = vault.Data.AllFolders, entries = vault.Data.AllEntries }, jsonOpts));
        Console.WriteLine($"generated {vault.Data.AllFolders.Count} folders, {vault.Data.AllEntries.Count} entries");
        return 0;
    }
    case "verify":
    {
        var expected = JsonDocument.Parse(File.ReadAllText(args[2])).RootElement;
        var password = expected.GetProperty("password").GetString()!;
        var want = JsonSerializer.Deserialize<List<VaultEntry>>(expected.GetProperty("entries").GetRawText())!;
        var wantFolders = JsonSerializer.Deserialize<List<VaultFolder>>(expected.GetProperty("folders").GetRawText())!;

        using var vault = Vault.Open(File.ReadAllText(args[1]), password);
        var got = vault.Data.AllEntries;
        var gotFolders = vault.Data.AllFolders;
        var ok = got.SequenceEqual(want) && gotFolders.SequenceEqual(wantFolders);   // VaultEntry сравнивает теги поэлементно
        Console.WriteLine(ok ? $"OK: {gotFolders.Count} folders, {got.Count} entries match" : "MISMATCH");
        return ok ? 0 : 1;
    }
    default:
        Console.Error.WriteLine("unknown command"); return 2;
}
