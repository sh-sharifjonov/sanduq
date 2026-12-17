import { useLocalSearchParams } from 'expo-router';
import { EntryView } from '../../../src/ui/EntryView';
import { DialogHost } from '../../../src/ui/Dialogs';

export default function EntryRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <><EntryView id={String(id ?? '')} /><DialogHost /></>;
}
