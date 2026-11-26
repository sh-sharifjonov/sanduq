namespace Sanduq.Core;

public class VaultException(string message) : Exception(message);

/// <summary>Файл не соответствует формату или повреждён.</summary>
public sealed class VaultFormatException(string message) : VaultException(message);

/// <summary>Неверный мастер-пароль или файл подменён (различить невозможно by design).</summary>
public sealed class WrongPasswordException()
    : VaultException("Wrong master password or the vault file is corrupted.");
