namespace Sanduq.App.Services;

/// <summary>Аккаунт Google для строки статуса. Только адрес почты, без токенов.</summary>
public interface IAccountInfo
{
    /// <summary>Адрес вошедшего аккаунта; <c>null</c> — неизвестен (в строке статуса не показывается).</summary>
    string? Email { get; }
}

/// <summary>Запасной вариант: адрес аккаунта не определяется (scope только <c>drive.appdata</c>).</summary>
public sealed class UnknownAccountInfo : IAccountInfo
{
    public string? Email => null;
}
