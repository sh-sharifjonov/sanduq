// Android: «потянуть — обновить» без системного кружка поверх карточки (RefreshList.android.tsx).
import React from 'react';
import { FlatList, RefreshControl, Text } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { REFRESH_GAP, RefreshList } from '../src/ui/RefreshList.android';

const at = (y: number) => ({ nativeEvent: { contentOffset: { x: 0, y } } });
let finish: () => void;
const onRefresh = jest.fn(() => new Promise<void>((r) => { finish = r; }));
let scrollTo: jest.SpyInstance;

beforeEach(() => {
  jest.clearAllMocks();
  scrollTo = jest.spyOn(FlatList.prototype, 'scrollToOffset').mockImplementation(() => undefined);
  render(<RefreshList data={[1]} keyExtractor={String} renderItem={() => <Text>строка</Text>} header={<Text>карточка</Text>} onRefresh={onRefresh} />);
});
afterEach(() => { scrollTo.mockRestore(); });

const pullTo = async (y: number) => {
  const list = screen.UNSAFE_getByType(FlatList);
  fireEvent(list, 'scrollBeginDrag', at(REFRESH_GAP));
  fireEvent(list, 'scroll', at(y));
  await act(async () => { list.props.onScrollEndDrag(at(y)); });
};

test('место под значок — в списке над карточкой и в покое спрятано', () => {
  const p = screen.UNSAFE_getByType(FlatList).props;
  expect(p.contentOffset).toEqual({ x: 0, y: REFRESH_GAP });
  expect(screen.UNSAFE_queryByType(RefreshControl)).toBeNull();
  expect(screen.getByTestId('refresh-indicator', { includeHiddenElements: true })).toBeTruthy();
  expect(screen.queryByTestId('refresh-indicator')).toBeNull();   // от скринридера место скрыто
});

test('потянули до конца — обновление один раз, место открыто до его окончания, потом прячется', async () => {
  await pullTo(0);
  await pullTo(0);
  expect(onRefresh).toHaveBeenCalledTimes(1);
  expect(scrollTo).toHaveBeenCalledTimes(1);
  expect(scrollTo).toHaveBeenLastCalledWith({ offset: 0, animated: true });
  await act(async () => { finish(); });
  expect(scrollTo).toHaveBeenLastCalledWith({ offset: REFRESH_GAP, animated: true });
  await pullTo(0);
  expect(onRefresh).toHaveBeenCalledTimes(2);
});

// 38 dp — не целое число пикселей: короткий список (выбрана папка) останавливается на 37,7. Повторная прокрутка оттуда шла бы по кругу,
// а пока список «едет», React Native не отдаёт нажатия ни папкам, ни записям.
test('короткий список встал на долю точки выше — прокрутка не повторяется', async () => {
  await pullTo(0);
  await act(async () => { finish(); });
  scrollTo.mockClear();
  const list = screen.UNSAFE_getByType(FlatList);
  fireEvent(list, 'scroll', at(REFRESH_GAP - 0.3));
  fireEvent(list, 'momentumScrollEnd', at(REFRESH_GAP - 0.3));
  expect(scrollTo).not.toHaveBeenCalled();
  fireEvent(list, 'scroll', at(20));
  fireEvent(list, 'momentumScrollEnd', at(20));
  expect(scrollTo).toHaveBeenCalledTimes(1);   // остановились посередине — место под значок всё ещё прячется
});

test('не дотянули — без обновления, место прячется; обычная прокрутка ничего не трогает', async () => {
  await pullTo(30);
  expect(onRefresh).not.toHaveBeenCalled();
  expect(scrollTo).toHaveBeenLastCalledWith({ offset: REFRESH_GAP, animated: true });
  scrollTo.mockClear();
  await pullTo(400);
  expect(onRefresh).not.toHaveBeenCalled();
  expect(scrollTo).not.toHaveBeenCalled();
});
