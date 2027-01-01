// «Добавить код» (ADR 0016): камера или вставленная ссылка → проверка, куда попадёт каждый код → запись в хранилище.
// Ключи живут только в состоянии страницы; блокировка её размонтирует.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Linking, PermissionsAndroid, ScrollView, StyleSheet, View } from 'react-native';
import * as ExpoClipboard from 'expo-clipboard';
import type { VaultEntry } from '../../../../packages/core/src/sanduq';
import {
  OtpImportError, addExportPart, isGoogleAccount, missingParts, planOtpImport, readOtpQr,
  type OtpAccount, type OtpChoice, type OtpExportPart, type OtpImportResult, type SkippedAccount,
} from '../../../../packages/core/src/otpImport';
import { QrScanner } from '../../modules/sanduq-qr';
import { useUiStore, type OtpSource } from '../store/uiStore';
import { useVaultStore } from '../store/vaultStore';
import { sortByTitle } from '../services/homeModel';
import { SearchField } from './SearchField';
import { Body, Button, Card, Group, Row, Screen, ScreenHeader, SectionLabel, useScrollPad } from './components';
import { useBack } from './motion';
import { radius, useTheme } from './theme';
import {
  CAMERA_FAILED, GOOGLE_ACCOUNT_WARNING, GOOGLE_HINT, KEEP_OLD_TEXT, NOT_APPLIED_TEXT, NO_CAMERA, NO_CAMERA_ACCESS, PASTE_EMPTY, PASTE_LABEL,
  SCAN_GOOGLE, SCAN_SITE, SITE_HINT, SLOW_HINT, SLOW_HINT_GOOGLE, SLOW_MS, TOGETHER_TEXT, partsText, skippedText,
} from './otpText';

interface Found { accounts: OtpAccount[]; skipped: SkippedAccount[] }

const who = (a: { issuer: string; name: string }) => [a.issuer, a.name].filter(Boolean).join(' · ') || 'Без названия';
const entryLabel = (e: VaultEntry) => [e.title, e.username].filter(Boolean).join(' · ');

function Scan({ source, onFound }: { source: OtpSource; onFound: (f: Found) => void }) {
  const t = useTheme();
  const [access, setAccess] = useState<'asking' | 'granted' | 'denied'>('asking');
  const [parts, setParts] = useState<OtpExportPart[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [slow, setSlow] = useState(false);
  const last = useRef('');   // камера присылает один и тот же код на каждом кадре

  const ask = useCallback(async () => {
    if (!QrScanner) return;
    const r = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.CAMERA!).catch(() => null);
    setAccess(r === PermissionsAndroid.RESULTS.GRANTED ? 'granted' : 'denied');
  }, []);
  useEffect(() => { void ask(); }, [ask]);
  const watching = QrScanner !== null && access === 'granted' && !failed;
  useEffect(() => {
    setSlow(false);
    if (!watching) return;
    const t = setTimeout(() => setSlow(true), SLOW_MS);
    return () => clearTimeout(t);
  }, [watching, parts, error]);   // прочитали хоть что-то — отсчёт заново

  const read = (text: string) => {
    try {
      const qr = readOtpQr(text);
      setError(null);
      if (qr.kind === 'account') { onFound({ accounts: [qr.account], skipped: [] }); return; }
      const next = addExportPart(parts, qr.part);
      setParts(next);
      if (missingParts(next).length === 0) finish(next);
    } catch (e) {
      setError(e instanceof OtpImportError ? e.message : 'Не удалось прочитать QR-код.');
    }
  };
  const finish = (list: OtpExportPart[]) => onFound({ accounts: list.flatMap((p) => p.accounts), skipped: list.flatMap((p) => p.skipped) });
  // Ссылка длинная, руками её не набирают: кнопка вместо поля, и клавиатура не закрывает камеру.
  const paste = async () => {
    const text = (await ExpoClipboard.getStringAsync().catch(() => '')).trim();
    if (/^otpauth(-migration)?:/i.test(text)) read(text); else setError(PASTE_EMPTY);
  };
  const missing = missingParts(parts);

  return (
    <>
      <Body muted>{source === 'google' ? GOOGLE_HINT : SITE_HINT}</Body>
      {!QrScanner ? <Body>{NO_CAMERA}</Body> : null}
      {QrScanner && access === 'denied' ? (
        <>
          <Body danger>{NO_CAMERA_ACCESS}</Body>
          <Button title="Разрешить камеру" secondary onPress={() => void ask()} />
          <Button title="Открыть настройки телефона" secondary onPress={() => void Linking.openSettings()} />
        </>
      ) : null}
      {QrScanner && access === 'granted' && !failed ? (
        <View accessibilityLabel="Камера: наведите на QR-код" accessible style={[s.camera, { backgroundColor: t.sunken }]}>
          <QrScanner style={StyleSheet.absoluteFill} onFailure={() => setFailed(true)}
            onCode={(e) => { const { text } = e.nativeEvent; if (text !== last.current) { last.current = text; read(text); } }} />
        </View>
      ) : null}
      {watching && slow ? <View accessibilityLiveRegion="polite"><Body>{source === 'google' ? SLOW_HINT_GOOGLE : SLOW_HINT}</Body></View> : null}
      {failed ? (
        <>
          <Body danger>{CAMERA_FAILED}</Body>
          <Button title="Попробовать снова" secondary onPress={() => setFailed(false)} />
        </>
      ) : null}
      {error ? <View accessibilityLiveRegion="polite"><Body danger>{error}</Body></View> : null}
      {parts.length > 0 && missing.length > 0 ? (
        <>
          <View accessibilityLiveRegion="polite"><Body>{partsText(parts.length, parts[0]!.count, missing)}</Body></View>
          <Button title="Продолжить без остальных" secondary onPress={() => finish(parts)} />
          <Button title="Начать заново" secondary onPress={() => { setParts([]); setError(null); last.current = ''; }} />
        </>
      ) : null}
      <Button title={PASTE_LABEL} secondary onPress={() => void paste()} />
    </>
  );
}

/** entryId — добавить в запись; null — новая запись; 'skip' — не переносить. */
type Target = { entryId: string | null } | 'skip';

function Review({ found, onDone }: { found: Found; onDone: (r: OtpImportResult) => void }) {
  const vault = useVaultStore((s) => s.vault);
  const rev = useVaultStore((s) => s.rev);
  // План — один раз: фоновая синхронизация не должна менять выбор под рукой. Изменившуюся запись отсеет сама запись кодов.
  const [plan] = useState(() => planOtpImport(vault?.entriesList ?? [], found.accounts));
  const [targets, setTargets] = useState<Target[]>(() => plan.map((i) => (i.duplicateOf !== null ? 'skip' : { entryId: i.suggestedEntryId })));
  const [picking, setPicking] = useState<number | null>(null);
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const live = useRef(true);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  useBack(picking !== null, () => { setPicking(null); setQuery(''); });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const free = useMemo(() => sortByTitle((query.trim() === '' ? vault?.entriesList : vault?.search(query)) ?? []).filter((e) => e.totp === ''), [vault, rev, query]);

  if (picking !== null) {
    const taken = new Set(targets.flatMap((x, i) => (x !== 'skip' && x.entryId && i !== picking ? [x.entryId] : [])));
    const pick = (target: Target) => { setTargets((all) => all.map((x, i) => (i === picking ? target : x))); setPicking(null); setQuery(''); };
    return (
      <>
        <SectionLabel>{who(plan[picking]!.account)}</SectionLabel>
        <Group>
          <Row title="Новая запись" onPress={() => pick({ entryId: null })} />
          <Row title="Не переносить" onPress={() => pick('skip')} />
        </Group>
        <SearchField label="Поиск записи" placeholder="Поиск записи" value={query} onChange={setQuery} />
        <Body muted>Записи, где ещё нет кода:</Body>
        {free.every((e) => taken.has(e.id)) ? <Body muted>Ничего не найдено.</Body> : (
          <Group>
            {free.filter((e) => !taken.has(e.id)).map((e) => (
              <Row key={e.id} title={e.title || 'Без названия'} subtitle={e.username || null} accessibilityLabel={`Добавить в запись: ${entryLabel(e)}`}
                onPress={() => pick({ entryId: e.id })} />
            ))}
          </Group>
        )}
        <Button title="К списку кодов" secondary onPress={() => { setPicking(null); setQuery(''); }} />
      </>
    );
  }

  const choices: OtpChoice[] = plan.flatMap((item, i) => {
    const x = targets[i]!;
    return x === 'skip' ? [] : [{ account: item.account, entryId: x.entryId }];
  });
  const targetText = (i: number): string => {
    const x = targets[i]!;
    if (x === 'skip') return 'Не переносить';
    const e = x.entryId ? vault?.find(x.entryId) : undefined;
    return e ? `Добавить в запись «${entryLabel(e)}»` : 'Новая запись';
  };
  const save = async () => {
    setBusy(true); setError(null);
    const r = await useVaultStore.getState().importOtp(choices);
    if (!live.current) return;
    setBusy(false);
    if (r.ok) onDone(r.value); else setError(r.message);
  };

  return (
    <>
      <Body muted>Проверьте, куда попадут коды. Нажмите на строку, чтобы изменить.</Body>
      <Group>
        {plan.map((item, i) => {
          if (item.duplicateOf === null) return <Row key={i} title={who(item.account)} subtitle={targetText(i)} disabled={busy} onPress={() => setPicking(i)} />;
          const e = item.duplicateOf ? vault?.find(item.duplicateOf) : undefined;
          return <Row key={i} title={who(item.account)} subtitle={e ? `Уже есть в записи «${entryLabel(e)}»` : 'Повтор: такой код уже в списке'} />;
        })}
        {found.skipped.map((a, i) => <Row key={`s${i}`} title={who(a)} subtitle={skippedText[a.reason]} />)}
      </Group>
      {choices.some((c) => isGoogleAccount(c.account)) ? <Card><Body danger>{GOOGLE_ACCOUNT_WARNING}</Body></Card> : null}
      <Body muted>{TOGETHER_TEXT}</Body>
      {error ? <Body danger>{error}</Body> : null}
      <Button title={`Добавить коды (${choices.length})`} busy={busy} disabled={choices.length === 0} onPress={() => void save()} />
    </>
  );
}

/** Страница поверх хранилища (uiStore.otpAdd). */
export function OtpAddPage({ source }: { source: OtpSource }) {
  const [found, setFound] = useState<Found | null>(null);
  const [result, setResult] = useState<OtpImportResult | null>(null);
  const scrollPad = useScrollPad();
  const close = () => useUiStore.getState().setOtpAdd(null);
  const back = () => (found && !result ? setFound(null) : close());
  useBack(true, back);
  return (
    <Screen bleed>
      <ScreenHeader title={source === 'google' ? SCAN_GOOGLE : SCAN_SITE} onBack={back} />
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={[s.page, { paddingBottom: scrollPad }]} keyboardShouldPersistTaps="handled">
        {result ? (
          <>
            <Body>{`Добавлено кодов: ${result.attached + result.created}.`}</Body>
            {result.notApplied.length > 0 ? <Body danger>{`${NOT_APPLIED_TEXT}: ${result.notApplied.map(who).join(', ')}.`}</Body> : null}
            <Body>{KEEP_OLD_TEXT}</Body>
            <Button title="Готово" onPress={close} />
          </>
        ) : found ? <Review found={found} onDone={setResult} /> : <Scan source={source} onFound={setFound} />}
      </ScrollView>
    </Screen>
  );
}

const s = StyleSheet.create({
  page: { gap: 12 },
  camera: { aspectRatio: 1, borderRadius: radius.card, overflow: 'hidden' },
});
