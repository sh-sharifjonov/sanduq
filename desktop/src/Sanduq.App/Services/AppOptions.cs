using Sanduq.Core.Crypto;

namespace Sanduq.App.Services;

/// <summary>Настройки, внедряемые в сервисы приложения. Тесты подставляют быстрый KDF.</summary>
public sealed record AppOptions
{
    /// <summary>Параметры Argon2id для новых хранилищ. По умолчанию — из ядра (<see cref="KdfParams.Default"/>).</summary>
    public KdfParams Kdf { get; init; } = KdfParams.Default;
}
