using Avalonia.Controls;
using Avalonia.Headless;
using Avalonia.Headless.XUnit;
using Avalonia.Input;
using Avalonia.Threading;
using Avalonia.VisualTree;
using Sanduq.App.ViewModels;
using Sanduq.App.Views;

namespace Sanduq.App.Tests;

public sealed class FolderRenameFocusHeadlessTests
{
    private static async Task PumpUntilAsync(Func<bool> condition)
    {
        for (var i = 0; i < 200 && !condition(); i++)
        {
            Dispatcher.UIThread.RunJobs();
            await Task.Delay(10);
        }
        Dispatcher.UIThread.RunJobs();
        Assert.True(condition());
    }

    [AvaloniaTheory]
    [InlineData(false)]   // «+» у заголовка «Папки» (корень)
    [InlineData(true)]    // «Новая подпапка» (родитель раскрывается)
    public async Task NewFolder_FromKeyboard_FocusesRenameBox(bool subfolder)
    {
        using var s = new MainScreen();
        var window = App.CreateMainWindow(s.App.Services);
        window.Show();
        Dispatcher.UIThread.RunJobs();
        var view = Assert.Single(window.GetVisualDescendants().OfType<VaultView>());

        var button = view.GetVisualDescendants().OfType<Button>().Single(b => b.Name == "NewFolderButton");
        button.Focus();
        if (subfolder) s.Vm.SelectedFolder = s.Node(s.Personal);
        if (subfolder) s.Vm.NewFolderCommand.Execute(s.Node(s.Personal));
        else
        {
            window.KeyPressQwerty(PhysicalKey.Space, RawInputModifiers.None);
            window.KeyReleaseQwerty(PhysicalKey.Space, RawInputModifiers.None);
        }

        await PumpUntilAsync(() => s.Vm.Folders.SelectMany(f => f.SelfAndDescendantsForTest())
            .Any(n => n.IsEditing));
        var editing = s.Vm.Folders.SelectMany(f => f.SelfAndDescendantsForTest()).Single(n => n.IsEditing);
        await PumpUntilAsync(() => TopLevel.GetTopLevel(view)?.FocusManager?.GetFocusedElement()
            is TextBox { DataContext: FolderNodeViewModel node } && node == editing);
        window.Close();
    }
}
