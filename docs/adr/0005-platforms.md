# ADR 0005 — Поддерживаемые платформы

**Статус:** принято · 2026-11-26 · дополнено ADR 0007 (веб-хранилище — шестой клиент, первым; desktop переходит на TS)

## Решение
Пять платформ, все поддерживаются полноценно:

| Платформа | Клиент | Минимум | Сборка |
|---|---|---|---|
| Windows | `Sanduq.App` (Avalonia) | Windows 10 1809+, x64 / arm64 | self-contained single-file; позже MSIX |
| macOS | `Sanduq.App` (Avalonia) | macOS 12+, Apple Silicon / Intel | `.app`-бандл, подпись Developer ID + нотаризация, `.dmg` |
| Linux | `Sanduq.App` (Avalonia) | glibc-дистрибутивы x64 / arm64 (Ubuntu 22.04+, Fedora 39+) | AppImage (основной), `.deb` (опционально) |
| Android | `mobile/app` (Expo) | Android 8.0+ (API 26) | AAB/APK, подпись release-ключом |
| iOS | `mobile/app` (Expo) | iOS 16+ | EAS Build / Xcode, нужен Apple Developer Program |

## Принципы
- Один код на группу: Desktop — один Avalonia-проект для трёх ОС, Mobile — один Expo-проект для двух.
- Всё платформенное — за интерфейсами (`ARCHITECTURE.md` §2.2, §3.2); общий код не содержит `if (OperatingSystem.IsWindows())`.
- Где у ОС нет нужной возможности — документированный запасной вариант, а не тихое отключение защиты.
- CI: ядро и Sync тестируются на `windows-latest`, `ubuntu-latest`, `macos-latest`.
  Mobile — сборка Android в CI (M4+); iOS-сборка — EAS (M6+).
- Перед релизом — ручной QA на каждой из пяти платформ (`ROADMAP.md`, M9).

## Последствия
- Для macOS и iOS нужен Apple Developer Program (99 USD/год) — подпись, нотаризация, установка на устройства.
  Без него: macOS — запуск через «Открыть» в контекстном меню; iOS — только сборки на 7 дней.
- Для iOS-сборки без Mac — EAS Build (облако Expo).
