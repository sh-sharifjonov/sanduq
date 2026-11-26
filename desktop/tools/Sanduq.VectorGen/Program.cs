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
        vault.Data.Add(new VaultEntry { Title = "GitHub", Username = "shuhrat", Password = "gh-p@ss\"\\", Url = "https://github.com", Tags = ["dev"] });
        vault.Data.Add(new VaultEntry { Title = "Банк", Username = "+992 900 00 00 00", Password = "Ёжик🔐", Notes = "строка 1\nстрока 2" });
        var gone = vault.Data.Add(new VaultEntry { Title = "Удалить меня", Password = "x" });
        vault.Data.Delete(gone.Id);

        Directory.CreateDirectory(args[1]);
        File.WriteAllText(Path.Combine(args[1], "vault-from-csharp.json"), vault.Save());
        File.WriteAllText(Path.Combine(args[1], "vault-from-csharp.expected.json"),
            JsonSerializer.Serialize(new { password, entries = vault.Data.AllEntries }, jsonOpts));
        Console.WriteLine($"generated {vault.Data.AllEntries.Count} entries");
        return 0;
    }
    case "verify":
    {
        var expected = JsonDocument.Parse(File.ReadAllText(args[2])).RootElement;
        var password = expected.GetProperty("password").GetString()!;
        var want = JsonSerializer.Deserialize<List<VaultEntry>>(expected.GetProperty("entries").GetRawText())!;

        using var vault = Vault.Open(File.ReadAllText(args[1]), password);
        var got = vault.Data.AllEntries;
        string[] none = [];
        var ok = got.Count == want.Count && got.Zip(want).All(p =>
            p.First with { Tags = none } == p.Second with { Tags = none } && p.First.Tags.SequenceEqual(p.Second.Tags));
        Console.WriteLine(ok ? $"OK: {got.Count} entries match" : "MISMATCH");
        return ok ? 0 : 1;
    }
    default:
        Console.Error.WriteLine("unknown command"); return 2;
}
