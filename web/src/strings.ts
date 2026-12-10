// UI strings live here, not in components (docs/UI.md: v1 is Russian, ready for more languages).
export const strings = {
  appName: 'Sanduq',
  openVaultTitle: 'Открыть хранилище',
  openVaultHint: 'Хранилище зашифровано и лежит в вашем Google Drive. Войдите в Google, чтобы открыть его.',
  signIn: 'Войти через Google',
  cancel: 'Отмена',
  // Google sign-in states (UI.md §5.3), keyed by GoogleAuth state.
  signInNotConfigured: 'Вход в Google не настроен (VITE_GOOGLE_CLIENT_ID).',
  signInWaiting: 'Завершите вход в окне Google.',
  signInDone: 'Вход в Google выполнен.',
  'signIn:popup-blocked':
    'Браузер заблокировал окно входа. Разрешите всплывающие окна для этого сайта (значок в адресной строке) и нажмите ещё раз.',
  'signIn:cancelled': 'Вход не завершён — окно Google закрыто.',
  'signIn:access-denied':
    'Без доступа к Google Drive Sanduq негде хранить пароли. Нажмите «Войти через Google» и разрешите доступ.',
  'signIn:scope-denied':
    'Без доступа к Google Drive Sanduq негде хранить пароли. Нажмите «Войти через Google» и разрешите доступ.',
  'signIn:invalid-token': 'Google вернул неподходящий ответ. Попробуйте войти ещё раз.',
  'signIn:network': 'Нет соединения с Google. Проверьте интернет и попробуйте снова.',
  'signIn:needs-user-gesture': 'Сессия Google закончилась. Нажмите «Войти через Google».',
  searching: 'Ищем хранилище в Google Drive…',
  searchFailed: 'Не удалось связаться с Google Drive. Проверьте интернет и попробуйте снова.',
  retry: 'Попробовать снова',
  masterPassword: 'Мастер-пароль',
  repeatPassword: 'Повторите пароль',
  unlockTitle: (modified: Date) => `Найдено хранилище в Google Drive · изменено ${modified.toLocaleDateString('ru-RU')}`,
  open: 'Открыть',
  opening: 'Открываем…',
  wrongPassword: 'Неверный мастер-пароль.',
  openFailed: 'Не удалось открыть хранилище: файл повреждён или имеет неизвестный формат.',
  kdfHint:
    'Ключ вычисляется на этом устройстве — так подбор пароля становится очень дорогим. Обычно это занимает 1–3 секунды.',
  createTitle: 'Создание хранилища',
  passwordTooShort: 'Минимум 12 символов.',
  passwordMismatch: 'Пароли не совпадают.',
  noRecoveryWarning:
    'Мастер-пароль невозможно восстановить. Если вы его забудете, доступ к данным будет потерян навсегда.',
  understood: 'Я понимаю, что пароль нельзя восстановить',
  createVault: 'Создать хранилище',
  creating: 'Создаём хранилище…',
  saving: 'Сохраняем в Google Drive…',
  saveFailed: 'Не удалось сохранить в Google Drive. Нажмите «Создать хранилище», чтобы повторить.',
  vaultOpened: (n: number) => `Хранилище открыто · ${n} записей`,
  themeLabel: 'Тема',
  themeSystem: 'Системная',
  themeLight: 'Светлая',
  themeDark: 'Тёмная',
} as const;
