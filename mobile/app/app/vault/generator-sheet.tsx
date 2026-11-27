import { router } from 'expo-router';
import { useUiStore } from '../../src/store/uiStore';
import { Button, Screen, Title } from '../../src/ui/components';
import { GeneratorPanel } from '../../src/ui/GeneratorPanel';

/** Генератор «листом» из редактора: «Использовать» подставляет пароль в форму. */
export default function GeneratorSheet() {
  const close = () => { useUiStore.getState().clearGenerator(); router.back(); };
  return (
    <Screen>
      <Title>Генератор</Title>
      <GeneratorPanel onUse={(pw) => { useUiStore.getState().generator?.onUse(pw); close(); }} />
      <Button title="Закрыть" secondary onPress={close} />
    </Screen>
  );
}
