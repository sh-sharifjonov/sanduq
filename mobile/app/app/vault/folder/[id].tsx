import { useLocalSearchParams } from 'expo-router';
import { FolderListScreen } from '../../../src/ui/FolderListScreen';

export default function FolderRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <FolderListScreen folderId={String(id ?? '')} />;
}
