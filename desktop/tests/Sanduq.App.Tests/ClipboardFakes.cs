using Avalonia.Input;
using Sanduq.App.Services;
using Sanduq.App.Services.Clipboard;
using Sanduq.Core;

namespace Sanduq.App.Tests;

/// <summary>Буфер обмена в памяти: синхронный, как будто ОС ответила сразу.</summary>
internal sealed class FakeClipboardBackend : IClipboardBackend
{
    public DataTransfer? Data { get; private set; }
    public string? Text { get; private set; }
    public int SetCalls { get; private set; }
    public int ClearCalls { get; private set; }

    /// <summary>Буфер не принимает дополнительные форматы (как отказ платформы).</summary>
    public bool RejectExtraFormats { get; set; }

    public bool FailReads { get; set; }
    public bool FailWrites { get; set; }

    public Task SetAsync(IAsyncDataTransfer data)
    {
        if (FailWrites) throw new InvalidOperationException("clipboard unavailable");
        var transfer = Assert.IsType<DataTransfer>(data);
        if (RejectExtraFormats && transfer.Formats.Any(f => f != DataFormat.Text))
            throw new NotSupportedException("format rejected");
        SetCalls++;
        Data = transfer;
        Text = transfer.TryGetText();
        return Task.CompletedTask;
    }

    public Task<string?> TryGetTextAsync() =>
        FailReads ? Task.FromException<string?>(new InvalidOperationException("read failed")) : Task.FromResult(Text);

    public Task ClearAsync()
    {
        ClearCalls++;
        Data = null;
        Text = null;
        return Task.CompletedTask;
    }

    /// <summary>Пользователь скопировал что-то в другом приложении.</summary>
    public void CopyFromElsewhere(string text)
    {
        Data = null;
        Text = text;
    }
}

/// <summary>Сессия, которой можно «заблокироваться» без настоящего хранилища.</summary>
internal sealed class FakeVaultSession : IVaultSession
{
    public Vault? Current => null;
    public bool IsUnlocked => false;
    public event EventHandler? Locked;
    public event EventHandler? Saved { add { } remove { } }
    public void Open(Vault vault) { }
    public Task SaveAsync(CancellationToken ct = default) => Task.CompletedTask;
    public void Lock() => Locked?.Invoke(this, EventArgs.Empty);
    public int LockedSubscribers => Locked?.GetInvocationList().Length ?? 0;
}
