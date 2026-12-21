import { parseCsv, isProbablyHtml, toNumber } from './csv.mjs';
import { canonicalIndexName } from './indices.mjs';

const HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126 Safari/537.36',
  'Accept': 'text/csv,text/plain,*/*',
  'Referer': 'https://www.nseindia.com/',
};
const ddmmyyyy = iso => iso.slice(8, 10) + iso.slice(5, 7) + iso.slice(0, 4);

export const nseUrls = {
  constituents: () => 'https://nsearchives.nseindia.com/content/indices/ind_nifty500list.csv',
  indexConstituents: slug => `https://nsearchives.nseindia.com/content/indices/ind_${slug}list.csv`,
  bhavcopy: iso => `https://nsearchives.nseindia.com/products/content/sec_bhavdata_full_${ddmmyyyy(iso)}.csv`,
  indexClose: iso => `https://nsearchives.nseindia.com/content/indices/ind_close_all_${ddmmyyyy(iso)}.csv`,
  fnoLots: () => 'https://nsearchives.nseindia.com/content/fo/fo_mktlots.csv',
};

export class MissingFileError extends Error {}
export class FetchFailedError extends Error {}

// Returns CSV text, or throws MissingFileError for 404 / HTML error pages
// (weekends, holidays, not-yet-published). Network/5xx errors are retried,
// then thrown as FetchFailedError so the caller can abort without writing.
export async function fetchCsv(url, { fetchImpl = fetch, retries = 3, sleep = ms => new Promise(r => setTimeout(r, ms)) } = {}) {
  let lastError;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetchImpl(url, { headers: HEADERS, redirect: 'follow' });
      const text = await res.text();
      if (res.status === 404 || isProbablyHtml(text)) throw new MissingFileError(`No CSV at ${url} (HTTP ${res.status})`);
      if (!res.ok) throw new FetchFailedError(`HTTP ${res.status} for ${url}`);
      if (!text.includes(',')) throw new MissingFileError(`Unexpected non-CSV body at ${url}`);
      return text;
    } catch (err) {
      if (err instanceof MissingFileError) throw err;
      lastError = err;
      if (attempt < retries) await sleep(800 * (attempt + 1));
    }
  }
  throw new FetchFailedError(`Failed to fetch ${url}: ${lastError?.message || lastError}`);
}

const MONTHS = { jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06', jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12' };
// Accepts 18-Dec-2026, 18-DEC-2026, 18/12/2026, 2026-12-18 → 2026-12-18 (or null)
export function parseNseDate(value) {
  const s = String(value || '').trim();
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = s.match(/^(\d{1,2})[- ]([A-Za-z]{3})[A-Za-z]*[- ](\d{4})$/);
  if (m && MONTHS[m[2].toLowerCase()]) return `${m[3]}-${MONTHS[m[2].toLowerCase()]}-${m[1].padStart(2, '0')}`;
  m = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  return null;
}

export function parseConstituents(text) {
  const rows = parseCsv(text);
  const out = [];
  for (const r of rows) {
    const symbol = (r.Symbol || r.SYMBOL || '').trim();
    if (!symbol) continue;
    out.push({
      symbol,
      company: (r['Company Name'] || r['Company'] || symbol).trim(),
      industry: (r.Industry || r.INDUSTRY || 'Other').trim(),
    });
  }
  if (out.length < 400) throw new Error(`Constituent list looks wrong: only ${out.length} rows parsed`);
  return out;
}

// Returns { date, stocks: {SYM: [close, high, low, volume, turnoverLacs]} }
// Only EQ-series rows for wanted symbols are kept. Internal DATE1 must match
// the requested date, otherwise the file is treated as missing (NSE sometimes
// serves a different session / error body for unpublished dates).
export function parseBhavcopy(text, wantedSymbols, expectedIso) {
  const rows = parseCsv(text);
  const stocks = {};
  let fileDate = null;
  for (const r of rows) {
    const symbol = (r.SYMBOL || '').trim();
    if (!symbol || !wantedSymbols.has(symbol)) continue;
    if ((r.SERIES || '').trim() !== 'EQ') continue;
    fileDate = fileDate || parseNseDate(r.DATE1);
    const close = toNumber(r.CLOSE_PRICE), high = toNumber(r.HIGH_PRICE), low = toNumber(r.LOW_PRICE);
    const volume = toNumber(r.TTL_TRD_QNTY), turnover = toNumber(r.TURNOVER_LACS);
    if (close === null) continue;
    stocks[symbol] = [close, high, low, volume, turnover];
  }
  if (!Object.keys(stocks).length) throw new MissingFileError('Bhavcopy contained no wanted EQ rows');
  if (expectedIso && fileDate && fileDate !== expectedIso) {
    throw new MissingFileError(`Bhavcopy internal date ${fileDate} != requested ${expectedIso}`);
  }
  return { date: fileDate || expectedIso, stocks };
}

// Returns { date, indices: { 'Nifty 500': close, ... } } for wanted indices only.
export function parseIndexClose(text, expectedIso) {
  const rows = parseCsv(text);
  const indices = {};
  let fileDate = null;
  for (const r of rows) {
    const name = canonicalIndexName(r['Index Name'] || '');
    if (!name) continue;
    fileDate = fileDate || parseNseDate(r['Index Date']);
    const close = toNumber(r['Closing Index Value']);
    if (close !== null) indices[name] = close;
  }
  if (!('Nifty 500' in indices)) throw new MissingFileError('Index file has no Nifty 500 close');
  if (expectedIso && fileDate && fileDate !== expectedIso) {
    throw new MissingFileError(`Index file internal date ${fileDate} != requested ${expectedIso}`);
  }
  return { date: fileDate || expectedIso, indices };
}

// Parse one index constituent CSV (same format as the Nifty 500 list) into a
// de-duplicated symbol list. Throws when there is no Symbol column or no rows,
// so the caller can skip that index instead of storing junk.
export function parseIndexConstituentSymbols(text) {
  const rows = parseCsv(text);
  if (!rows.length || !('Symbol' in rows[0] || 'SYMBOL' in rows[0])) {
    throw new Error('Constituent CSV has no Symbol column');
  }
  const symbols = [...new Set(rows.map(r => (r.Symbol || r.SYMBOL || '').trim()).filter(Boolean))];
  if (!symbols.length) throw new Error('Constituent CSV contained no symbols');
  return symbols;
}

// Fetch constituent symbols for every index in slugMap ({indexName: slug}).
// Failure-tolerant by design: an index whose CSV fails is simply omitted from
// the result — it never fails the whole daily update.
export async function fetchIndexConstituents(slugMap, { fetchImpl, concurrency = 6, log = () => {} } = {}) {
  const entries = Object.entries(slugMap);
  const out = {};
  let next = 0;
  async function worker() {
    while (next < entries.length) {
      const [name, slug] = entries[next++];
      try {
        out[name] = parseIndexConstituentSymbols(await fetchCsv(nseUrls.indexConstituents(slug), { fetchImpl, retries: 1 }));
      } catch (err) {
        log(`[update] Constituents unavailable for ${name} (${slug}): ${err.message} — skipping`);
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, entries.length) }, worker));
  return out;
}

// fo_mktlots.csv: index underlyings first, then a heading row
// "Derivatives on Individual Securities", then one row per F&O stock:
// UNDERLYING,SYMBOL,<expiry lot sizes...>. Return stock symbols only.
export function parseFnoSymbols(text) {
  const lines = String(text || '').split(/\r?\n/);
  const start = lines.findIndex(l => /Derivatives on Individual Securities/i.test(l));
  if (start < 0) return [];
  const out = [];
  for (const line of lines.slice(start + 1)) {
    const cols = line.split(',').map(c => c.trim());
    const symbol = (cols[1] || '').toUpperCase();
    if (/^[A-Z0-9&._-]{1,20}$/.test(symbol) && cols[0]) out.push(symbol);
  }
  return [...new Set(out)];
}

export async function fetchFnoSymbols({ log = () => {} } = {}) {
  try {
    const symbols = parseFnoSymbols(await fetchCsv(nseUrls.fnoLots()));
    log(`[update] F&O stocks list: ${symbols.length} symbols`);
    return symbols;
  } catch (err) {
    log(`[update] F&O list fetch failed (${err.message}); keeping previous list if any`);
    return [];
  }
}
