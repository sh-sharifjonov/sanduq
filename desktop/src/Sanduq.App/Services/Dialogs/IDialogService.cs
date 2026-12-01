using Sanduq.App.ViewModels;

namespace Sanduq.App.Services;

/// <summary>
/// Окна-диалоги главного экрана: модальный редактор записи и окно-утилита генератора (<c>Ctrl+G</c>) и окно настроек.
/// ViewModel'и открывают окна только через этот интерфейс; без окна-владельца (тесты ViewModel) методы — no-op.
/// </summary>
public interface IDialogService
{
    /// <summary>Показать редактор модально (владелец — главное окно). Закрытие окна крестиком = «Отмена».</summary>
    void ShowEntryEditor(EntryEditorViewModel editor);

    /// <summary>Закрыть редактор (после сохранения, отмены или блокировки).</summary>
    void CloseEntryEditor();

    /// <summary>Показать окно генератора (немодальное); если оно уже открыто — вывести вперёд.</summary>
    void ShowGenerator(PasswordGeneratorViewModel generator);

    void CloseGenerator();

    /// <summary>
    /// Показать окно настроек (немодальное, один экземпляр; повторный вызов выводит его вперёд). Его
    /// <see cref="SettingsViewModel"/> создаёт сервис; закрытие окна стирает введённые пароли.
    /// </summary>
    void ShowSettings();

    /// <summary>Закрыть окно настроек (блокировка, уход с экрана хранилища).</summary>
    void CloseSettings();
}
