using Sanduq.Core;

namespace Sanduq.App.Services;

/// <summary>
/// Создание и открытие хранилища (Argon2id). Методы синхронные и долгие — ViewModel'и вызывают их через
/// <see cref="Task.Run(Action)"/>, чтобы не блокировать UI-поток.
/// </summary>
public interface IVaultFactory
{
    Vault Create(string masterPassword);

    /// <summary>Бросает <see cref="WrongPasswordException"/> / <see cref="VaultFormatException"/>.</summary>
    Vault Open(string json, string masterPassword);
}

/// <summary>Реализация на ядре: <see cref="Vault.Create"/> с <see cref="AppOptions.Kdf"/>, <see cref="Vault.Open"/>.</summary>
public sealed class CoreVaultFactory(AppOptions options) : IVaultFactory
{
    public Vault Create(string masterPassword) => Vault.Create(masterPassword, options.Kdf);

    public Vault Open(string json, string masterPassword) => Vault.Open(json, masterPassword);
}
