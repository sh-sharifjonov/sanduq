import { useEffect, useState } from 'react';
import { Icon } from '../src/main/Icon';
import { Ask } from './Ask';
import { ALL_SITES, grantedSites, patternOf, revokeSites } from './hint';
import { SITE_ORIGIN } from './manifest';

/** A match pattern for people: all https sites → «Все сайты https», the rest as an address. */
const nameOf = (pattern: string) => {
  const m = /^(\*|https?):\/\/\*\/\*$/.exec(pattern);
  if (pattern === '<all_urls>' || m?.[1] === '*') return 'Все сайты';
  return m ? `Все сайты ${m[1]}` : pattern.replace(/\/\*$/, '');
};

/** The icon in login fields (ADR 0015). The browser itself asks for every new site; the service worker does the rest: the popup may close at that moment. */
export function HintSettings({ origin, onClose }: { origin: string | null; onClose: () => void }) {
  const [sites, setSites] = useState<string[] | null>(null);
  const [everywhere, setEverywhere] = useState(false);
  const [note, setNote] = useState('');
  useEffect(() => {
    const read = () => void grantedSites().then(setSites);
    read();
    chrome.permissions.onAdded.addListener(read);
    chrome.permissions.onRemoved.addListener(read);
    return () => { chrome.permissions.onAdded.removeListener(read); chrome.permissions.onRemoved.removeListener(read); };
  }, []);
  if (!sites) return <main className="vault-screen ext" aria-busy="true" />;

  const grant = (pattern: string) => {
    setEverywhere(false);
    setNote('');
    // Called right in the click: Chrome wants a user gesture.
    chrome.permissions.request({ origins: [pattern] }).then((ok) => setNote(ok ? 'Включено.' : 'Доступ не разрешён, значка не будет.'), () => setNote('Браузер не дал включить значок на этом сайте.'));
  };
  const revoke = (origins?: string[]) => void revokeSites(origins).then(() => setNote('Выключено.'), () => setNote('Не получилось. Уберите доступ в настройках расширений браузера.'));

  return (
    <main className="vault-screen ext">
      <h1>Значок в полях входа</h1>
      <p className="hint">Щелчок по значку открывает это окно, а заполняет по-прежнему только ваш щелчок здесь. Для значка браузер даст расширению доступ к выбранным сайтам.</p>
      {origin && origin !== SITE_ORIGIN && !sites.includes(patternOf(origin)) && !sites.includes(ALL_SITES) && (
        <button type="button" className="btn" onClick={() => grant(patternOf(origin))}>Включить на {new URL(origin).host}</button>
      )}
      {sites.length > 0
        ? <ul aria-label="Где включён значок">{sites.map((s) => (
          <li key={s}>
            <span className="site">{nameOf(s)}</span>
            <button type="button" className="ibtn" aria-label={`Выключить: ${nameOf(s)}`} title="Выключить" onClick={() => revoke([s])}><Icon name="close" size={17} /></button>
          </li>
        ))}</ul>
        : <p className="hint">Сейчас значок выключен везде.</p>}
      {everywhere
        ? (
          <Ask label="Все сайты" yes="Включить" onYes={() => grant(ALL_SITES)} onNo={() => setEverywhere(false)}>
            Расширение получит доступ ко всем страницам https, и любой из этих сайтов сможет узнать, что у вас стоит Sanduq. Записи и пароли сайтам не видны.
          </Ask>
        )
        : !sites.includes(ALL_SITES) && <button type="button" className="btn" onClick={() => setEverywhere(true)}>Включить на всех сайтах…</button>}
      {sites.length > 1 && <button type="button" className="btn" onClick={() => revoke()}>Выключить везде</button>}
      <p className="hint">Мастер-пароль вводите только в окне расширения. Если его просит страница сайта, это подделка.</p>
      <p className="note" role="status">{note}</p>
      <button type="button" className="btn" onClick={onClose}>Назад</button>
    </main>
  );
}
