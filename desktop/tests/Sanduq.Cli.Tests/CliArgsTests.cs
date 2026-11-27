namespace Sanduq.Cli.Tests;

public sealed class CliArgsTests
{
    [Theory]
    [InlineData()]
    [InlineData("help")]
    [InlineData("--help")]
    [InlineData("-h")]
    public void Help(params string[] args) => Assert.IsType<CliCommand.Help>(CliArgs.Parse(args));

    [Fact]
    public void Simple_commands()
    {
        Assert.IsType<CliCommand.Login>(CliArgs.Parse(["login"]));
        Assert.IsType<CliCommand.Init>(CliArgs.Parse(["init"]));
        Assert.IsType<CliCommand.Sync>(CliArgs.Parse(["sync"]));
    }

    [Fact]
    public void List_with_and_without_query()
    {
        Assert.Equal(new CliCommand.List(null), CliArgs.Parse(["list"]));
        Assert.Equal(new CliCommand.List("почта"), CliArgs.Parse(["list", "почта"]));
    }

    [Fact]
    public void Add_with_options_in_any_order_and_inline_values()
    {
        Assert.Equal(new CliCommand.Add("Mail", "me@example.com", "https://mail.example.com"),
            CliArgs.Parse(["add", "--url", "https://mail.example.com", "Mail", "--username=me@example.com"]));
        Assert.Equal(new CliCommand.Add("Bank", "u", ""), CliArgs.Parse(["add", "-u", "u", "  Bank "]));
    }

    [Theory]
    [InlineData("frob")]
    [InlineData("login", "extra")]
    [InlineData("sync", "--force")]
    [InlineData("list", "a", "b")]
    [InlineData("list", "--all")]
    [InlineData("add")]
    [InlineData("add", "  ")]
    [InlineData("add", "a", "b")]
    [InlineData("add", "a", "--username")]
    [InlineData("add", "a", "--notes", "x")]
    [InlineData("add", "a", "--url", "x", "--url", "y")]
    public void Invalid_arguments_are_usage_errors(params string[] args) =>
        Assert.Throws<UsageException>(() => CliArgs.Parse(args));

    [Theory]
    [InlineData("add", "x", "--password", "hunter2")]
    [InlineData("add", "x", "--password=hunter2")]
    [InlineData("sync", "-p", "hunter2")]
    [InlineData("init", "--master-password=hunter2")]
    public void Password_flags_are_refused_without_echoing_the_value(params string[] args)
    {
        var e = Assert.Throws<UsageException>(() => CliArgs.Parse(args));
        Assert.DoesNotContain("hunter2", e.Message);
        Assert.Contains("Пароли не передаются", e.Message);
    }
}
