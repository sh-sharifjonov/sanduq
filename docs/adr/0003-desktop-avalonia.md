# ADR 0003 — Desktop UI на Avalonia 11

**Статус:** принято · 2026-11-26 · **заменяется ADR 0007** (TS-desktop; Avalonia поддерживается до паритета)

## Варианты
- **WPF** — зрелый, только Windows.
- **Avalonia 11** — XAML и MVVM как в WPF, работает на Windows/Linux/macOS, активно развивается.
- **MAUI** — слабее на desktop, не нужен (Android пишется на React Native).

## Решение
Avalonia 11 + CommunityToolkit.Mvvm + Microsoft.Extensions.Hosting (DI). Один проект для Windows, macOS
и Linux (см. ADR 0005). Платформенные вещи (хранилище секретов, блокировка сессии, пути, буфер) —
за интерфейсами в `Sanduq.Platform`.
