namespace Sanduq.Sync;

public enum SyncStatus
{
    /// <summary>Удалённо ничего не менялось, локальных правок нет.</summary>
    UpToDate,
    /// <summary>Локальные правки (или новое хранилище) загружены в Drive.</summary>
    Uploaded,
    /// <summary>Удалённые изменения слиты с локальными; результат записан локально и в Drive.</summary>
    Merged,
    /// <summary>Пароль сменили на другом устройстве (или это чужое хранилище): нужен мастер-пароль удалённого файла.</summary>
    NeedsPassword,
    /// <summary>Введённый пароль не подошёл к удалённому файлу.</summary>
    WrongPassword,
    /// <summary>В этом Google-аккаунте другое хранилище (другой vault key). Ничего не изменено.</summary>
    DifferentVault,
    /// <summary>Файл был в Drive (есть RemoteFileId), а теперь его нет. Загрузить заново — только с подтверждением.</summary>
    RemoteMissing,
    /// <summary>Нет сети / 5xx / 429: dirty сохранён, повтор через <see cref="SyncResult.RetryAfter"/>.</summary>
    Offline,
    /// <summary>401 и токен не обновился — нужен вход в Google. Данные доступны локально.</summary>
    AuthRequired,
    /// <summary>403 — доступ к Drive отозван.</summary>
    AccessRevoked,
    /// <summary>Удалённый файл повреждён. Drive не перезаписан; восстановить из ревизии Drive.</summary>
    RemoteCorrupted,
    /// <summary>Удалённый файл новее поддерживаемой версии формата. Запись в Drive запрещена.</summary>
    UpdateRequired,
}

/// <summary>Итог одного прогона <see cref="SyncEngine.SyncAsync"/>.</summary>
public sealed record SyncResult(SyncStatus Status)
{
    /// <summary>Для <see cref="SyncStatus.NeedsPassword"/>: удалённый файл (шифротекст) для <see cref="SyncEngine.MergeWithPasswordAsync"/>.</summary>
    public string? RemoteJson { get; init; }
    /// <summary>Для <see cref="SyncStatus.Offline"/>: через сколько повторить (экспоненциально, 5 с → 5 мин).</summary>
    public TimeSpan? RetryAfter { get; init; }
    /// <summary>Исходная ошибка для статусов-ошибок (сообщения не содержат секретов).</summary>
    public Exception? Error { get; init; }

    public bool IsSuccess => Status is SyncStatus.UpToDate or SyncStatus.Uploaded or SyncStatus.Merged;
}

/// <summary>Задержка повтора после временных ошибок: 5 с, 10 с, 20 с … не больше 5 минут.</summary>
public static class SyncBackoff
{
    public static readonly TimeSpan Initial = TimeSpan.FromSeconds(5);
    public static readonly TimeSpan Max = TimeSpan.FromMinutes(5);

    /// <param name="consecutiveFailures">Сколько временных ошибок подряд (≥ 1).</param>
    public static TimeSpan Delay(int consecutiveFailures)
    {
        if (consecutiveFailures < 1) throw new ArgumentOutOfRangeException(nameof(consecutiveFailures));
        var shift = Math.Min(consecutiveFailures - 1, 16);   // 5 с · 2^16 давно больше максимума
        var delay = TimeSpan.FromTicks(Initial.Ticks << shift);
        return delay < Max ? delay : Max;
    }
}
