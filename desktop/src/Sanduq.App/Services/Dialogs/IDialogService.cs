using Sanduq.App.ViewModels;

namespace Sanduq.App.Services;

/// <summary>
/// Окна-диалоги главного экрана: модальный редактор записи и окно-утилита генератора (<c>Ctrl+G</c>).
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
}
