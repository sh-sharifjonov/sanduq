// JS-обёртка локального Expo-модуля sanduq-autofill (ADR 0014). Только Android; в jest и на iOS `SanduqAutofillNative === null`.
import { requireOptionalNativeModule } from 'expo-modules-core';

export interface AutofillNative {
  /** 'unsupported' — Android до 8.0 или автозаполнения нет в прошивке. */
  state(): 'unsupported' | 'off' | 'on';
  /** Открыть системный выбор сервиса; false — такого экрана на устройстве нет. */
  requestEnable(): Promise<boolean>;
  disable(): Promise<void>;
  /** Сейчас открыто окно выбора записи (AutofillActivity). */
  isFilling(): boolean;
  /** Вернуть системе логин и пароль или одноразовый код (пустая строка — нечего) и закрыть окно; false — запрос уже не тот. */
  fill(requestId: string, username: string, password: string, code: string): Promise<boolean>;
  cancel(requestId: string): Promise<void>;
}

export const SanduqAutofillNative: AutofillNative | null = requireOptionalNativeModule<AutofillNative>('SanduqAutofill');
