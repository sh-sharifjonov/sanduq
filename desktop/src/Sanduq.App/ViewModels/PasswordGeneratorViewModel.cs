using System.Globalization;
using CommunityToolkit.Mvvm.ComponentModel;
using CommunityToolkit.Mvvm.Input;
using Sanduq.App.Resources;
using Sanduq.Core.Crypto;

namespace Sanduq.App.ViewModels;

/// <summary>
/// Генератор паролей в popover у поля пароля (UI.md): длина 8–128, наборы символов, «исключить похожие»,
/// индикатор энтропии и «сгенерировать заново». Генерация — только <see cref="PasswordGenerator"/> из Core.
/// Любое изменение параметров сразу даёт новый пароль. Сгенерированное значение никуда не пишется и не логируется.
/// </summary>
public sealed partial class PasswordGeneratorViewModel : ObservableObject
{
    private readonly Action<string> _use;
    private bool _suspend;

    /// <param name="use">Вставить пароль в поле (вызывается по «Использовать»).</param>
    public PasswordGeneratorViewModel(Action<string> use)
    {
        _use = use;
        Regenerate();
    }

    public int MinLength => PasswordOptions.MinLength;
    public int MaxLength => PasswordOptions.MaxLength;

    /// <summary>Значение ползунка (двойное, как у Slider); <see cref="Length"/> — целое в пределах 8–128.</summary>
    [ObservableProperty]
    [NotifyPropertyChangedFor(nameof(Length))]
    private double _lengthValue = PasswordOptions.DefaultLength;

    public int Length => Math.Clamp((int)Math.Round(LengthValue), PasswordOptions.MinLength, PasswordOptions.MaxLength);

    [ObservableProperty] private bool _lowercase = true;
    [ObservableProperty] private bool _uppercase = true;
    [ObservableProperty] private bool _digits = true;
    [ObservableProperty] private bool _symbols = true;
    [ObservableProperty] private bool _excludeSimilar;

    [ObservableProperty]
    [NotifyCanExecuteChangedFor(nameof(UseCommand))]
    [NotifyPropertyChangedFor(nameof(HasPassword))]
    private string _generated = "";

    [ObservableProperty] private double _entropyBits;

    [ObservableProperty] private string _entropyText = "";

    /// <summary>Сообщение, если не выбран ни один набор.</summary>
    [ObservableProperty] private string? _errorMessage;

    public bool HasPassword => Generated.Length > 0;

    public PasswordOptions Options => new()
    {
        Length = Length, Lowercase = Lowercase, Uppercase = Uppercase, Digits = Digits, Symbols = Symbols,
        ExcludeSimilar = ExcludeSimilar,
    };

    partial void OnLengthValueChanged(double value) => RegenerateIfIdle();
    partial void OnLowercaseChanged(bool value) => RegenerateIfIdle();
    partial void OnUppercaseChanged(bool value) => RegenerateIfIdle();
    partial void OnDigitsChanged(bool value) => RegenerateIfIdle();
    partial void OnSymbolsChanged(bool value) => RegenerateIfIdle();
    partial void OnExcludeSimilarChanged(bool value) => RegenerateIfIdle();

    private void RegenerateIfIdle()
    {
        if (!_suspend) Regenerate();
    }

    [RelayCommand]
    private void Regenerate()
    {
        var options = Options;
        if (!(options.Lowercase || options.Uppercase || options.Digits || options.Symbols))
        {
            Generated = "";
            EntropyBits = 0;
            EntropyText = "";
            ErrorMessage = Strings.GenNoSets;
            return;
        }

        ErrorMessage = null;
        Generated = PasswordGenerator.Generate(options);
        EntropyBits = PasswordGenerator.EntropyBits(options);
        EntropyText = string.Format(CultureInfo.CurrentCulture, Strings.GenEntropy, Math.Round(EntropyBits), Level(EntropyBits));
    }

    private static string Level(double bits) => bits switch
    {
        < 50 => Strings.StrengthWeak,
        < 80 => Strings.StrengthMedium,
        _ => Strings.StrengthStrong,
    };

    /// <summary>«Использовать»: вставить сгенерированный пароль в поле и забыть его здесь.</summary>
    [RelayCommand(CanExecute = nameof(HasPassword))]
    private void Use()
    {
        if (Generated.Length == 0) return;
        _use(Generated);
    }

    /// <summary>Закрытие popover: сгенерированное значение не хранится дольше нужного.</summary>
    public void Reset()
    {
        _suspend = true;
        try { Generated = ""; }
        finally { _suspend = false; }
    }
}
