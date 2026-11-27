using System.Text;

namespace Sanduq.Platform.Tests;

public class SecretClipboardFormatsTests
{
    [Fact]
    public void Windows_excludes_from_history_and_cloud_with_dword_zero()
    {
        var formats = SecretClipboardFormats.For(ClipboardSecretMarker.Windows);

        Assert.Equal(
            ["ExcludeClipboardContentFromMonitorProcessing", "CanIncludeInClipboardHistory", "CanUploadToCloudClipboard"],
            formats.Select(f => f.Name));
        Assert.All(formats, f => Assert.Equal(new byte[4], f.Data));
    }

    [Fact]
    public void MacOS_uses_concealed_type()
    {
        var format = Assert.Single(SecretClipboardFormats.For(ClipboardSecretMarker.MacOS));
        Assert.Equal("org.nspasteboard.ConcealedType", format.Name);
        Assert.NotEmpty(format.Data);
    }

    [Fact]
    public void Kde_hint_is_secret()
    {
        var format = Assert.Single(SecretClipboardFormats.For(ClipboardSecretMarker.Kde));
        Assert.Equal("x-kde-passwordManagerHint", format.Name);
        Assert.Equal("secret", Encoding.UTF8.GetString(format.Data));
    }

    [Fact]
    public void None_has_no_markers() => Assert.Empty(SecretClipboardFormats.For(ClipboardSecretMarker.None));

    [Fact]
    public void Each_call_returns_fresh_buffers()
    {
        var a = SecretClipboardFormats.For(ClipboardSecretMarker.Kde)[0].Data;
        a[0] = 0;
        Assert.Equal("secret", Encoding.UTF8.GetString(SecretClipboardFormats.For(ClipboardSecretMarker.Kde)[0].Data));
    }
}
