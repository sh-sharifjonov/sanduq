// Настройки → «Автозаполнение» (только Android 8+). Включает сервис система: здесь состояние и переход к её выбору (ADR 0014).
import React, { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { Body, Group, Row, SectionLabel, Toggle, Txt } from '../ui/components';
import { autofill } from './autofill';

export const NO_SYSTEM_SCREEN = 'Не удалось открыть системный выбор. Найдите «Автозаполнение» в настройках телефона и выберите Sanduq.';

export function AutofillSettings() {
  const [state, setState] = useState(() => autofill.state());
  const [error, setError] = useState(false);
  // Выбирают в системном окне: состояние перечитываем при возврате.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') setState(autofill.state()); });
    return () => sub.remove();
  }, []);
  if (state === 'unsupported') return null;   // об этом говорит «Что поддерживается на этом устройстве»

  const toggle = async () => {
    setError(false);
    if (state === 'on') await autofill.disable();
    else setError(!(await autofill.requestEnable()));
    setState(autofill.state());
  };
  return (
    <>
      <SectionLabel>Автозаполнение</SectionLabel>
      <Group inset={68}>
        <Row icon="key" title="Заполнять в приложениях и на сайтах"
          subtitle={state === 'on' ? 'Включено: Sanduq выбран в системе' : 'Выключено · выбирается в настройках Android'}
          right={<Toggle accessibilityLabel="Автозаполнение" value={state === 'on'}
            onValueChange={() => { void toggle().catch(() => setError(true)); }} />} />
      </Group>
      <Txt size={13} tone="muted" style={{ paddingHorizontal: 6 }}>
        Нажмите на поле входа и выберите «Sanduq — выбрать запись». Без вашего выбора ничего не заполняется. В Chrome включите ещё:
        Настройки → Службы автозаполнения → Автозаполнение с помощью другого сервиса.
      </Txt>
      {error ? <Body danger>{NO_SYSTEM_SCREEN}</Body> : null}
    </>
  );
}
