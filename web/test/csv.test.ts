import { describe, expect, it } from 'vitest';
import { CsvError, parseCsv, writeCsv } from '../src/main/csv';
import { exportCsv, parseImport } from '../src/main/csvImport';
import { entry } from './fakeVault';

describe('csv', () => {
  it('reads quotes, escaped quotes, line breaks inside cells, BOM and mixed line endings', () => {
    const text = '﻿a,b\r\n"x,1","he said ""hi"""\n"two\nlines",\r\n\r\nlast,row';
    expect(parseCsv(text)).toEqual([['a', 'b'], ['x,1', 'he said "hi"'], ['two\nlines', ''], ['last', 'row']]);
  });
  it('rejects an unterminated quote', () => {
    expect(() => parseCsv('a,b\n"oops,1')).toThrow(CsvError);
  });
  it('writes what it reads', () => {
    const rows = [['n', 'v'], ['a,b', 'q"q'], ['x\ny', '']];
    expect(parseCsv(writeCsv(rows))).toEqual(rows);
    expect(writeCsv([['a', 'b']])).toBe('a,b\r\n');
  });
});

describe('parseImport', () => {
  it('Chrome', () => {
    const p = parseImport('name,url,username,password,note\nSite,https://example.test,u1,fake-pw,hello\nOdd,javascript:alert(1),u2,fake-pw2,\n');
    expect(p.format).toBe('chrome');
    expect(p.entries).toHaveLength(2);
    expect(p.entries[0]).toMatchObject({ title: 'Site', url: 'https://example.test', username: 'u1', notes: 'hello', path: [] });
    expect(p.entries[1]!.url).toBe('javascript:alert(1)'); // kept as text
    expect(p.nonHttpUrls).toBe(1);
    expect(p.folderPaths).toEqual([]);
  });
  it('Bitwarden: folder → folder, nested by "/"', () => {
    const head = 'folder,favorite,type,name,notes,fields,reprompt,login_uri,login_username,login_password,login_totp';
    const p = parseImport(`${head}\nWork/Dev,1,login,Git,"n1\nn2",,0,https://git.test,dev,fake-a,\n,0,login,Top,,,0,,x,fake-b,\n`);
    expect(p.format).toBe('bitwarden');
    expect(p.entries[0]).toMatchObject({ title: 'Git', username: 'dev', password: 'fake-a', notes: 'n1\nn2', path: ['Work', 'Dev'] });
    expect(p.entries[1]!.path).toEqual([]);
    expect(p.folderPaths.sort()).toEqual(['Work', 'Work/Dev']);
  });
  it('KeePassXC: Root is dropped, groups become a tree', () => {
    const p = parseImport('"Group","Title","Username","Password","URL","Notes","TOTP"\n"Root","A","u","fake-1","","",""\n"Root/Mail/Work","B","u","fake-2","ftp://h.test","",""\n');
    expect(p.format).toBe('keepassxc');
    expect(p.entries.map((e) => e.path)).toEqual([[], ['Mail', 'Work']]);
    expect(p.folderPaths.sort()).toEqual(['Mail', 'Mail/Work']);
    expect(p.nonHttpUrls).toBe(1);
  });
  it('unknown or empty input is a clear error', () => {
    expect(() => parseImport('a,b,c\n1,2,3')).toThrow(CsvError);
    expect(() => parseImport('')).toThrow(CsvError);
  });
  it('export → import round trip keeps fields and folders', () => {
    const e = entry({ id: '1', title: 'T,1', username: 'u', password: 'fake "pw"', url: 'https://x.test', notes: 'a\nb', folderId: 'f' });
    const csv = exportCsv([e, entry({ id: '2', title: 'Plain' })], () => 'A/B');
    const p = parseImport(csv);
    expect(p.entries[0]).toMatchObject({ title: 'T,1', password: 'fake "pw"', notes: 'a\nb' });
    expect(csv.split('\r\n')[0]).toBe('name,url,username,password,note,folder');
    expect(csv).toContain(',A/B\r\n');
  });
});
