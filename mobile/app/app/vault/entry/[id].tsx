import { useLocalSearchParams } from 'expo-router';
import { EntryView } from '../../../src/ui/EntryView';

export default function EntryRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <EntryView id={String(id ?? '')} />;
}
