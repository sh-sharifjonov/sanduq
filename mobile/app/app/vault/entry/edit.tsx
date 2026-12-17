import { useLocalSearchParams } from 'expo-router';
import { EntryEditor } from '../../../src/ui/EntryEditor';
import { DialogHost } from '../../../src/ui/Dialogs';

/** Создание: без `id`, необязательный `folderId` (папка из фильтра главной). Правка: `id`. */
export default function EntryEditRoute() {
  const { id, folderId, folder } = useLocalSearchParams<{ id?: string; folderId?: string; folder?: string }>();
  return <><EntryEditor id={id} folder={folderId ?? folder} /><DialogHost /></>;
}
