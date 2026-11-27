import { useLocalSearchParams } from 'expo-router';
import { EntryEditor } from '../../../src/ui/EntryEditor';

export default function EntryEditRoute() {
  const { id, folder } = useLocalSearchParams<{ id?: string; folder?: string }>();
  return <EntryEditor id={id} folder={folder} />;
}
