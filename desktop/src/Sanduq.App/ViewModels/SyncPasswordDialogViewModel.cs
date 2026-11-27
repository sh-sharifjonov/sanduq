using CommunityToolkit.Mvvm.ComponentModel;
using CommunityToolkit.Mvvm.Input;
using Sanduq.App.Resources;
using Sanduq.App.Services;
using Sanduq.Sync;

namespace Sanduq.App.ViewModels;

/// <summary>
/// Диалог «пароль изменён на другом устройстве» (SYNC.md, NeedsPassword): пароль удалённого файла →
/// <see cref="ISyncService.MergeWithPasswordAsync"/>. Неверный пароль — ошибка, диалог открыт; любой другой
/// итог закрывает диалог (статус покажет строка). Пароль стирается после каждой попытки.
/// </summary>
public sealed partial class SyncPasswordDialogViewModel(ISyncService sync, Action close) : ViewModelBase
{
    [ObservableProperty]
    private string _password = "";

    [ObservableProperty]
    [NotifyCanExecuteChangedFor(nameof(SubmitCommand), nameof(CancelCommand))]
    private bool _isBusy;

    [ObservableProperty]
    private string? _errorMessage;

    private bool CanSubmit() => !IsBusy;

    [RelayCommand(CanExecute = nameof(CanSubmit))]
    private async Task SubmitAsync()
    {
        if (IsBusy || Password.Length == 0) return;
        IsBusy = true;
        ErrorMessage = null;
        var password = Password;
        try
        {
            // Дать окну отрисовать «Проверяем пароль…» до Argon2 в UI-потоке.
            await Task.Yield();
            var result = await sync.MergeWithPasswordAsync(password);
            if (result.Status == SyncStatus.WrongPassword) ErrorMessage = SyncStrings.ErrorWrongPassword;
            else close();
        }
        catch (Exception e) when (e is OperationCanceledException or InvalidOperationException)
        {
            close();   // хранилище заблокировали или удалённый файл уже не нужен
        }
        finally
        {
            Password = "";
            IsBusy = false;
        }
    }

    private bool CanCancel() => !IsBusy;

    [RelayCommand(CanExecute = nameof(CanCancel))]
    private void Cancel()
    {
        Password = "";
        close();
    }

    public override void OnNavigatedFrom() => Password = "";
}
