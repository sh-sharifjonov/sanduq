// Автозаполнение Android (ADR 0014): связь с нативным модулем. На iOS и в тестах модуля нет — всё «не поддерживается».
import { SanduqAutofillNative, type AutofillNative } from '../../modules/sanduq-autofill';

export type AutofillState = 'unsupported' | 'off' | 'on';
export type AutofillApi = AutofillNative;

export const autofill: AutofillApi = SanduqAutofillNative ?? {
  state: () => 'unsupported',
  requestEnable: async () => false,
  disable: async () => undefined,
  isFilling: () => false,
  fill: async () => false,
  cancel: async () => undefined,
};
