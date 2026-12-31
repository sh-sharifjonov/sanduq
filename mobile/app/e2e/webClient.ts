// Веб-клиент: боевая сборка в Chromium, действия — через интерфейс, как у пользователя. Сети нет: запросы перехватываются
// на уровне браузера (сайт — из папки сборки с заголовками из _headers, Google — FakeDrive), в сборке лазеек нет.
import { existsSync, readFileSync } from 'fs';
import { extname, join } from 'path';
import type { Browser, BrowserContext, Locator, Page, Route } from 'playwright-core';
import type { FakeDrive } from './fakeDrive';

const ORIGIN = 'https://sanduq.test';
const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml',
  '.wasm': 'application/wasm', '.woff2': 'font/woff2', '.png': 'image/png', '.ico': 'image/x-icon',
};

export interface EntryFields { title?: string; login?: string; password?: string; site?: string; totp?: string; codes?: string; group?: string }

export class WebClient {
  /** Нарушения CSP и необработанные ошибки страницы: после сценария список должен быть пуст. */
  readonly problems: string[] = [];
  token = '';

  private constructor(private readonly context: BrowserContext, readonly page: Page) {}

  static async start(browser: Browser, drive: FakeDrive): Promise<WebClient> {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'ru-RU', serviceWorkers: 'block' });
    context.setDefaultTimeout(30_000);
    const page = await context.newPage();
    const web = new WebClient(context, page);
    await context.route('**/*', (route) => web.serve(route, drive));
    page.on('pageerror', (e) => web.problems.push(`page error: ${e.name}`));
    page.on('console', (m) => { if (/Content Security Policy/i.test(m.text())) web.problems.push(m.text()); });
    return web;
  }

  close(): Promise<void> { return this.context.close(); }

  private async serve(route: Route, drive: FakeDrive): Promise<void> {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin === ORIGIN) return serveBuild(route, url.pathname);
    if (url.origin === 'https://accounts.google.com' && url.pathname === '/o/oauth2/v2/auth') {
      // Согласие уже дано: Google возвращает токен во фрагменте redirect_uri. COOP — как у настоящих страниц входа.
      this.token = drive.issueToken(url.searchParams.get('client_id') ?? '');
      const back = `${url.searchParams.get('redirect_uri')}#${new URLSearchParams({ state: url.searchParams.get('state') ?? '', access_token: this.token, token_type: 'Bearer', expires_in: '3599' })}`;
      return route.fulfill({
        status: 200, contentType: 'text/html', headers: { 'Cross-Origin-Opener-Policy': 'same-origin' },
        body: `<!doctype html><script>location.replace(${JSON.stringify(back)})</script>`,
      });
    }
    const res = await drive.handle({
      method: request.method(), url: request.url(), headers: await request.allHeaders(), body: request.postDataBuffer()?.toString('utf8') ?? '',
    });
    return route.fulfill({ status: res.status, contentType: res.type, headers: { 'Access-Control-Allow-Origin': ORIGIN }, body: res.body });
  }

  // ---- вход, создание, блокировка ----

  async signIn(): Promise<void> {
    await this.page.goto(`${ORIGIN}/`);
    await this.page.getByRole('button', { name: 'Войти через Google' }).click();
  }

  async createVault(password: string): Promise<void> {
    await this.page.getByRole('textbox', { name: 'Мастер-пароль', exact: true }).fill(password);
    await this.page.getByRole('textbox', { name: 'Повторите пароль' }).fill(password);
    await this.page.getByLabel('Я понимаю, что пароль нельзя восстановить').check();
    await this.page.getByLabel(/Создать аварийный набор/).uncheck();
    await this.page.getByRole('button', { name: 'Создать хранилище' }).click();
    await this.idle();
  }

  async submitUnlock(password: string): Promise<void> {
    await this.page.locator('#mp').fill(password);
    await this.page.getByRole('button', { name: 'Открыть', exact: true }).click();
  }

  async unlock(password: string): Promise<void> {
    await this.submitUnlock(password);
    await this.idle();
  }

  async lock(): Promise<void> {
    await this.page.getByRole('button', { name: 'Заблокировать' }).click();
    await this.page.locator('#mp').waitFor();
  }

  // ---- синк ----

  private status(...states: string[]): Locator {
    return this.page.locator(states.map((s) => `[data-sync=${s}]`).join(','));
  }

  /** Синк завершён успешно. */
  async idle(): Promise<void> { await this.status('synced', 'merged').waitFor(); }

  /** Кнопка «Синхронизировать» и успешный итог. */
  async sync(): Promise<void> {
    await this.pressSync();
    await this.idle();
  }

  pressSync(): Promise<void> { return this.page.getByRole('button', { name: 'Синхронизировать' }).click(); }

  // ---- записи и группы ----

  row(title: string): Locator { return this.page.locator('.kgrid [role=row][data-id]').filter({ hasText: title }); }

  async titles(): Promise<string[]> {
    return (await this.page.locator('.kgrid [role=row][data-id] .c.title .tt').allTextContents()).sort();
  }

  async addGroup(name: string): Promise<void> {
    await this.page.getByRole('treeitem', { name: 'Все записи' }).click();
    await this.page.keyboard.press('Alt+Shift+N');
    const dialog = this.page.getByRole('dialog');
    await dialog.getByLabel('Название группы').fill(name);
    await this.saveDialog(dialog);
  }

  async addEntry(fields: EntryFields): Promise<void> {
    await this.page.getByRole('button', { name: 'Добавить запись', exact: true }).click();
    await this.fillEditor(fields);
  }

  async editEntry(title: string, fields: EntryFields): Promise<void> {
    await this.row(title).click();
    await this.page.getByRole('button', { name: 'Изменить запись' }).click();
    await this.fillEditor(fields);
  }

  /** Единственное место, где сценарии удаляют запись на вебе (диалог меняется с корзиной). */
  async deleteEntry(title: string): Promise<void> {
    await this.row(title).click();
    await this.page.getByRole('button', { name: 'Удалить запись…' }).click();
    await this.page.getByRole('alertdialog').getByRole('button', { name: 'Удалить', exact: true }).click();
    await this.status('pending').waitFor();
  }

  private async fillEditor(f: EntryFields): Promise<void> {
    const dialog = this.page.getByRole('dialog');
    const fill = async (label: string, value: string | undefined) => {
      if (value !== undefined) await dialog.getByRole('textbox', { name: label, exact: true }).fill(value);
    };
    await fill('Название', f.title);
    await fill('Логин', f.login);
    await fill('Сайт', f.site);
    if (f.password !== undefined) await dialog.locator('.pw-card .pw-row input').fill(f.password);
    if (f.totp !== undefined) await dialog.locator('input[aria-describedby=totp-hint]').fill(f.totp);
    if (f.codes !== undefined) await dialog.locator('textarea[aria-describedby=codes-hint]').fill(f.codes);
    if (f.group !== undefined) {
      await dialog.getByRole('combobox').click();
      await this.page.getByRole('option', { name: f.group }).click();
    }
    await this.saveDialog(dialog);
  }

  /** Правка записана локально и ждёт отправки (синк — через 2 с или по кнопке). */
  private async saveDialog(dialog: Locator): Promise<void> {
    await dialog.getByRole('button', { name: 'Сохранить' }).click();
    await dialog.waitFor({ state: 'detached' });
    await this.status('pending').waitFor();
  }

  /** Панель сведений выбранной записи с открытыми секретами. */
  async read(title: string): Promise<{ login: string; password: string; group: string; totpCode: string | null; codes: { code: string; used: boolean }[] }> {
    // Снять и снова поставить выделение: панель перечитывается, глазки закрыты.
    await this.page.getByRole('treeitem', { name: 'Все записи' }).click();
    await this.row(title).click();
    const panel = this.page.getByRole('complementary', { name: 'Запись', exact: true });
    const eye = panel.getByRole('button', { name: 'Показать пароль' });
    if (await eye.count()) await eye.click();
    const showCodes = panel.getByRole('button', { name: 'Показать коды восстановления' });
    if (await showCodes.count()) await showCodes.click();
    const text = async (l: Locator) => ((await l.count()) ? ((await l.first().textContent()) ?? '') : '');
    const codes = await panel.locator('.bcodes li').evaluateAll((items) => items.map((li) => ({
      code: li.querySelector('.bcode')?.textContent ?? '', used: li.querySelector('[aria-pressed]')?.getAttribute('aria-pressed') === 'true',
    })));
    return {
      login: await text(panel.locator('.pillbtn[aria-label="Копировать логин"] .pv')),
      password: await text(panel.getByTestId('password')),
      group: (await text(panel.locator('.kd-path'))).replace(/^· /, ''),
      totpCode: (await text(panel.getByTestId('totp-code'))).replace(' ', '') || null,
      codes,
    };
  }

  async toggleFavorite(title: string): Promise<void> {
    await this.row(title).click();
    await this.page.getByRole('button', { name: 'Добавить в избранное' }).click();
  }

  async favorites(): Promise<string[]> {
    return (await this.page.locator('.kgrid [role=row][data-id]').filter({ has: this.page.locator('.fav-mark') }).locator('.tt').allTextContents()).sort();
  }

  // ---- мастер-пароль ----

  async changeMasterPassword(current: string, next: string): Promise<void> {
    await this.page.getByRole('link', { name: 'Настройки' }).click();
    await this.page.getByRole('button', { name: 'Сменить мастер-пароль…' }).click();
    const dialog = this.page.getByRole('dialog', { name: 'Смена мастер-пароля' });
    await dialog.getByLabel('Текущий мастер-пароль').fill(current);
    await dialog.getByRole('textbox', { name: 'Новый мастер-пароль' }).fill(next);
    await dialog.getByRole('textbox', { name: 'Повторите пароль' }).fill(next);
    await dialog.getByRole('button', { name: 'Продолжить' }).click();
    await dialog.waitFor({ state: 'detached' });
    await this.page.getByRole('dialog', { name: 'Настройки' }).getByRole('button', { name: 'Закрыть' }).click();
  }

  /** Баннер «пароль изменён на другом устройстве»: открыть диалог. */
  async openPasswordPrompt(): Promise<Locator> {
    await this.page.getByRole('button', { name: 'Ввести новый пароль' }).click();
    return this.page.getByRole('dialog', { name: 'Новый мастер-пароль' });
  }

  async submitNewPassword(dialog: Locator, password: string): Promise<void> {
    await dialog.getByLabel('Мастер-пароль').fill(password);
    await dialog.getByRole('button', { name: 'Объединить' }).click();
  }
}

/** Файлы сборки, как их отдаёт Cloudflare Pages: заголовки из _headers, адреса без .html. */
function serveBuild(route: Route, pathname: string): Promise<void> {
  const root = process.env.SANDUQ_E2E_WEB!;
  const path = pathname === '/' ? '/index.html' : extname(pathname) === '' ? `${pathname}.html` : pathname;
  const file = join(root, path);
  if (path.includes('..') || !existsSync(file)) return route.fulfill({ status: 404, body: '' });
  return route.fulfill({ status: 200, headers: { ...buildHeaders(root), 'Content-Type': TYPES[extname(path)] ?? 'application/octet-stream' }, body: readFileSync(file) });
}

function buildHeaders(root: string): Record<string, string> {
  const lines = readFileSync(join(root, '_headers'), 'utf8').split(/\r?\n/).filter((l) => /^\s+\S/.test(l));
  const headers = Object.fromEntries(lines.map((l) => { const at = l.indexOf(':'); return [l.slice(0, at).trim(), l.slice(at + 1).trim()]; }));
  if (!headers['Content-Security-Policy']) throw new Error('No CSP in _headers.');
  return headers;
}
