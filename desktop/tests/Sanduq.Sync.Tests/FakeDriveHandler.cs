using System.IO.Compression;
using System.Net;
using System.Text;
using System.Text.Json.Nodes;
using Google.Apis.Http;

namespace Sanduq.Sync.Tests;

/// <summary>
/// Drive v3 REST в памяти на уровне <see cref="HttpMessageHandler"/> — без сети. Понимает ровно те
/// вызовы, что делает <see cref="GoogleDriveRemote"/>: list (с пагинацией), get alt=media, resumable
/// create/update, delete. Ошибки внедряются очередью <see cref="FailNext"/>.
/// </summary>
internal sealed class FakeDriveHandler : HttpMessageHandler
{
    public sealed class DriveItem
    {
        public required string Id { get; init; }
        public string Name { get; set; } = GoogleDriveRemote.FileName;
        public long Version { get; set; } = 1;
        public DateTimeOffset Created { get; init; } = DateTimeOffset.UnixEpoch;
        public DateTimeOffset Modified { get; set; } = DateTimeOffset.UnixEpoch;
        public bool Trashed { get; set; }
        public string? Parent { get; init; } = "appDataFolder";
        public byte[] Content { get; set; } = [];
    }

    public List<DriveItem> Files { get; } = [];
    /// <summary>Размер страницы list (сервер может отдать меньше, чем просили).</summary>
    public int ServerPageSize { get; set; } = 100;
    /// <summary>Ответы-ошибки для следующих запросов (по порядку), независимо от URL.</summary>
    public Queue<(HttpStatusCode Status, string? Reason)> FailNext { get; } = new();
    /// <summary>Исключение транспорта для следующего запроса (нет сети).</summary>
    public Exception? ThrowNext { get; set; }
    public List<string> Requests { get; } = [];

    private readonly Dictionary<string, (string? FileId, JsonObject? Metadata)> _sessions = [];
    private int _nextId = 100;

    public DriveItem Add(string id, string json, long version, DateTimeOffset created)
    {
        var item = new DriveItem { Id = id, Version = version, Created = created, Modified = created, Content = Encoding.UTF8.GetBytes(json) };
        Files.Add(item);
        return item;
    }

    public GoogleDriveRemote CreateRemote() =>
        new(GoogleDriveRemote.CreateInitializer(credential: null, new Factory(this)));

    private sealed class Factory(HttpMessageHandler handler) : HttpClientFactory
    {
        protected override HttpMessageHandler CreateHandler(CreateHttpClientArgs args) => handler;
    }

    protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
    {
        var uri = request.RequestUri!;
        Requests.Add($"{request.Method} {uri.AbsolutePath}{uri.Query}");
        if (ThrowNext is { } e) { ThrowNext = null; throw e; }
        if (FailNext.TryDequeue(out var fail)) return Error(fail.Status, fail.Reason);

        var query = ParseQuery(uri.Query);
        var path = uri.AbsolutePath;
        var body = request.Content is null ? [] : await request.Content.ReadAsByteArrayAsync(ct);
        if (request.Content?.Headers.ContentEncoding.Contains("gzip") == true)
        {
            using var gz = new GZipStream(new MemoryStream(body), CompressionMode.Decompress);
            using var plain = new MemoryStream();
            await gz.CopyToAsync(plain, ct);
            body = plain.ToArray();
        }

        if (path == "/drive/v3/files" && request.Method == HttpMethod.Get) return List(query);
        if (path == "/drive/v3/about" && request.Method == HttpMethod.Get)
        {
            Assert.Equal("user/emailAddress", query["fields"]);
            return Json(HttpStatusCode.OK, new JsonObject { ["user"] = new JsonObject { ["emailAddress"] = AccountEmail } });
        }
        if (path.StartsWith("/drive/v3/files/", StringComparison.Ordinal))
        {
            var id = path["/drive/v3/files/".Length..];
            var file = Files.FirstOrDefault(f => f.Id == id && !f.Trashed);
            if (file is null) return Error(HttpStatusCode.NotFound, "notFound");
            if (request.Method == HttpMethod.Get && query.GetValueOrDefault("alt") == "media")
                return new HttpResponseMessage(HttpStatusCode.OK) { Content = new ByteArrayContent(file.Content) };
            if (request.Method == HttpMethod.Delete) { Files.Remove(file); return new HttpResponseMessage(HttpStatusCode.NoContent); }
        }
        if (path.StartsWith("/upload/drive/v3/files", StringComparison.Ordinal) && query.GetValueOrDefault("uploadType") == "resumable")
        {
            if (query.TryGetValue("upload_id", out var sessionId)) return Finish(sessionId, body);
            string? fileId = path.Length > "/upload/drive/v3/files/".Length ? path["/upload/drive/v3/files/".Length..] : null;
            if (fileId is not null && !Files.Any(f => f.Id == fileId && !f.Trashed)) return Error(HttpStatusCode.NotFound, "notFound");
            var metadata = body.Length == 0 ? null : JsonNode.Parse(body)!.AsObject();
            var session = "s" + _sessions.Count;
            _sessions[session] = (fileId, metadata);
            var response = new HttpResponseMessage(HttpStatusCode.OK);
            response.Headers.Location = new Uri($"https://www.googleapis.com{path}?uploadType=resumable&upload_id={session}");
            return response;
        }
        return Error(HttpStatusCode.BadRequest, "unexpectedRequest");
    }

    /// <summary>Ответ <c>about.get</c>.</summary>
    public string? AccountEmail { get; set; } = "user@example.com";

    private HttpResponseMessage List(Dictionary<string, string> query)
    {
        Assert.Equal("appDataFolder", query["spaces"]);
        Assert.Equal("name = 'vault.sanduq' and trashed = false", query["q"]);
        var all = Files.Where(f => f.Name == GoogleDriveRemote.FileName && !f.Trashed && f.Parent == "appDataFolder").ToList();
        var start = query.TryGetValue("pageToken", out var token) ? int.Parse(token) : 0;
        var page = all.Skip(start).Take(ServerPageSize).ToList();
        var json = new JsonObject { ["files"] = new JsonArray(page.Select(f => (JsonNode)Meta(f)).ToArray()) };
        if (start + page.Count < all.Count) json["nextPageToken"] = (start + page.Count).ToString();
        return Json(HttpStatusCode.OK, json);
    }

    private HttpResponseMessage Finish(string sessionId, byte[] content)
    {
        var (fileId, metadata) = _sessions[sessionId];
        DriveItem file;
        if (fileId is null)
        {
            Assert.Equal("vault.sanduq", (string?)metadata!["name"]);
            Assert.Equal("appDataFolder", (string?)metadata["parents"]![0]);
            Assert.Equal("application/octet-stream", (string?)metadata["mimeType"]);
            file = new DriveItem { Id = "new-" + _nextId++, Created = DateTimeOffset.UtcNow, Content = content };
            Files.Add(file);
        }
        else
        {
            file = Files.Single(f => f.Id == fileId);
            file.Content = content;
            file.Version++;
        }
        file.Modified = DateTimeOffset.UtcNow;
        return Json(HttpStatusCode.OK, Meta(file));
    }

    private static JsonObject Meta(DriveItem f) => new()
    {
        ["id"] = f.Id,
        ["version"] = f.Version.ToString(),   // Drive отдаёт int64 строкой
        ["modifiedTime"] = f.Modified.UtcDateTime.ToString("yyyy-MM-ddTHH:mm:ss.fffZ"),
        ["createdTime"] = f.Created.UtcDateTime.ToString("yyyy-MM-ddTHH:mm:ss.fffZ"),
    };

    private static HttpResponseMessage Error(HttpStatusCode status, string? reason)
    {
        var error = new JsonObject
        {
            ["error"] = new JsonObject
            {
                ["code"] = (int)status,
                ["message"] = "fake error",
                ["errors"] = new JsonArray(new JsonObject { ["reason"] = reason ?? "error", ["message"] = "fake error" }),
            },
        };
        return Json(status, error);
    }

    private static HttpResponseMessage Json(HttpStatusCode status, JsonNode node) => new(status)
    {
        Content = new StringContent(node.ToJsonString(), Encoding.UTF8, "application/json"),
    };

    private static Dictionary<string, string> ParseQuery(string query) =>
        query.TrimStart('?').Split('&', StringSplitOptions.RemoveEmptyEntries)
            .Select(p => p.Split('=', 2))
            .ToDictionary(p => Uri.UnescapeDataString(p[0]), p => p.Length > 1 ? Uri.UnescapeDataString(p[1].Replace('+', ' ')) : "");
}
