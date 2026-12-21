import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCsv, isProbablyHtml } from '../scripts/lib/csv.mjs';
import { parseConstituents, parseBhavcopy, parseIndexClose, parseNseDate, fetchCsv, MissingFileError } from '../scripts/lib/nse.mjs';

// Fixture CSVs in NSE formats (invented values, not market data).
test('parseCsv handles NSE space-after-comma and quoted commas', () => {
  const rows = parseCsv('SYMBOL, SERIES, NAME\nABC, EQ, "Foo, Bar Ltd"\n');
  assert.equal(rows[0].SYMBOL, 'ABC');
  assert.equal(rows[0].SERIES, 'EQ');
  assert.equal(rows[0].NAME, 'Foo, Bar Ltd');
});

test('parseNseDate accepts NSE date styles', () => {
  assert.equal(parseNseDate('18-Dec-2026'), '2026-12-18');
  assert.equal(parseNseDate('18-DEC-2026'), '2026-12-18');
  assert.equal(parseNseDate('2026-12-18'), '2026-12-18');
  assert.equal(parseNseDate('garbage'), null);
});

test('parseConstituents maps company/industry and rejects tiny lists', () => {
  const header = 'Company Name,Industry,Symbol,Series,ISIN Code';
  const body = Array.from({ length: 450 }, (_, i) => `Company ${i},Sector,SYM${i},EQ,INE000`).join('\n');
  const list = parseConstituents(header + '\n' + body);
  assert.equal(list.length, 450);
  assert.deepEqual(list[0], { symbol: 'SYM0', company: 'Company 0', industry: 'Sector' });
  assert.throws(() => parseConstituents(header + '\nOnly One,Sector,ONE,EQ,INE'), /only 1 rows/);
});

test('parseBhavcopy keeps wanted EQ rows and checks internal date', () => {
  const csv = [
    'SYMBOL, SERIES, DATE1, PREV_CLOSE, OPEN_PRICE, HIGH_PRICE, LOW_PRICE, LAST_PRICE, CLOSE_PRICE, AVG_PRICE, TTL_TRD_QNTY, TURNOVER_LACS, NO_OF_TRADES, DELIV_QTY, DELIV_PER',
    'AAA, EQ, 18-Dec-2026, 100, 101, 110, 99, 108, 108, 105, 5000, 5250, 100, 2500, 50',
    'AAA, BE, 18-Dec-2026, 100, 101, 110, 99, 108, 999, 105, 5, 5, 1, 1, 20',
    'ZZZ, EQ, 18-Dec-2026, 10, 10, 11, 9, 10, 10, 10, 100, 10, 5, 50, 50',
  ].join('\n');
  const parsed = parseBhavcopy(csv, new Set(['AAA']), '2026-12-18');
  assert.deepEqual(parsed.stocks.AAA, [108, 110, 99, 5000, 5250]);
  assert.equal(parsed.stocks.ZZZ, undefined);
  // Wrong internal date (e.g. NSE served another session) → treated as missing.
  assert.throws(() => parseBhavcopy(csv, new Set(['AAA']), '2026-12-19'), MissingFileError);
});

test('parseIndexClose keeps wanted indices, requires Nifty 500', () => {
  const csv = [
    'Index Name,Index Date,Open Index Value,High Index Value,Low Index Value,Closing Index Value,Points Change,Change(%),Volume,Turnover (Rs. Cr.)',
    'Nifty 500,18-DEC-2026,24000,24200,23900,24122.05,90,0.38,0,0',
    'Nifty Pharma,18-DEC-2026,31000,31800,30900,31742.70,470,1.51,0,0',
    'Nifty 500 TRI,18-DEC-2026,1,1,1,99999,1,1,0,0',
  ].join('\n');
  const parsed = parseIndexClose(csv, '2026-12-18');
  assert.equal(parsed.indices['Nifty 500'], 24122.05);
  assert.equal(parsed.indices['Nifty Pharma'], 31742.70);
  assert.equal(Object.keys(parsed.indices).length, 2);
  assert.throws(() => parseIndexClose('Index Name,Index Date,Closing Index Value\nNifty 50,18-DEC-2026,1', '2026-12-18'), MissingFileError);
});

test('fetchCsv: 404 and HTML bodies are MissingFileError (holiday handling)', async () => {
  const notFound = async () => ({ ok: false, status: 404, text: async () => 'not found' });
  await assert.rejects(fetchCsv('https://example.invalid/x.csv', { fetchImpl: notFound, retries: 0 }), MissingFileError);
  const html = async () => ({ ok: true, status: 200, text: async () => '<!DOCTYPE html><html><body>error</body></html>' });
  await assert.rejects(fetchCsv('https://example.invalid/x.csv', { fetchImpl: html, retries: 0 }), MissingFileError);
  assert.equal(isProbablyHtml('<html>'), true);
  assert.equal(isProbablyHtml('SYMBOL,SERIES'), false);
});

test('fetchCsv: transient network failure is retried, then succeeds', async () => {
  let calls = 0;
  const flaky = async () => {
    calls++;
    if (calls < 3) throw new Error('socket reset');
    return { ok: true, status: 200, text: async () => 'A,B\n1,2' };
  };
  const text = await fetchCsv('https://example.invalid/x.csv', { fetchImpl: flaky, retries: 3, sleep: async () => {} });
  assert.equal(text, 'A,B\n1,2');
  assert.equal(calls, 3);
});

import { parseIndexConstituentSymbols, fetchIndexConstituents } from '../scripts/lib/nse.mjs';
import { INDEX_META, INDEX_CONSTITUENT_SLUGS } from '../scripts/lib/indices.mjs';

test('parseIndexConstituentSymbols extracts and de-duplicates symbols', () => {
  const csv = 'Company Name,Industry,Symbol,Series,ISIN Code\nFoo Ltd,Pharma,FOO,EQ,INE1\nBar Ltd,Pharma,BAR,EQ,INE2\nFoo Again,Pharma,FOO,EQ,INE1\n';
  assert.deepEqual(parseIndexConstituentSymbols(csv), ['FOO', 'BAR']);
  assert.throws(() => parseIndexConstituentSymbols('Name,Price\nFoo,10'), /no Symbol column/);
  assert.throws(() => parseIndexConstituentSymbols('Symbol,Series\n'), /no Symbol column|no symbols/);
});

test('INDEX_CONSTITUENT_SLUGS only names known indices', () => {
  for (const name of Object.keys(INDEX_CONSTITUENT_SLUGS)) assert.ok(name in INDEX_META, name);
  assert.equal(INDEX_CONSTITUENT_SLUGS['Nifty Pharma'], 'niftypharma');
});

test('fetchIndexConstituents skips failures, never throws', async () => {
  const fetchImpl = async url => url.includes('niftypharma')
    ? { ok: true, status: 200, text: async () => 'Company Name,Industry,Symbol,Series,ISIN Code\nFoo,Pharma,FOO,EQ,INE1' }
    : { ok: false, status: 404, text: async () => 'not found' };
  const out = await fetchIndexConstituents(
    { 'Nifty Pharma': 'niftypharma', 'Nifty Bank': 'niftybank' }, { fetchImpl });
  assert.deepEqual(out, { 'Nifty Pharma': ['FOO'] });
});
