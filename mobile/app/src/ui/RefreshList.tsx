import React, { useState } from 'react';
import { FlatList, RefreshControl, type FlatListProps } from 'react-native';
import { useTheme } from './theme';

export type RefreshListProps<T> = Pick<FlatListProps<T>, 'data' | 'keyExtractor' | 'renderItem' | 'ListEmptyComponent' | 'contentContainerStyle'>
  & { header: React.ReactElement; onRefresh: () => Promise<void> };

/** Список с «потянуть — обновить»: значок между тем, что над списком, и его шапкой. iOS раздвигает место сама; Android — RefreshList.android.tsx. */
export function RefreshList<T>({ header, onRefresh, ...list }: RefreshListProps<T>) {
  const t = useTheme();
  const [refreshing, setRefreshing] = useState(false);
  const run = async () => {
    setRefreshing(true);
    try { await onRefresh(); } finally { setRefreshing(false); }
  };
  return (
    <FlatList {...list} showsVerticalScrollIndicator={false} style={{ flex: 1 }} keyboardShouldPersistTaps="handled" ListHeaderComponent={header}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void run()} tintColor={t.accentText} />} />
  );
}
