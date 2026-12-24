// Smart Money (FII/DII) + Nifty Options (end-of-day) extras.
//
// Sources (official NSE, fetched in the same evening update):
// - FII/DII cash-market provisional figures: NSE's fiidiiTradeReact JSON.
//   It only ever returns the latest session, so the updater stores each
//   session in data/fii-dii-history.json and the chart builds up over time.
// - Nifty options open interest: the daily F&O bhavcopy (UDiFF zip) from
//   NSE archives. End-of-day only — no live OI, IV or Greeks in this file.
//
// Everything here is failure-tolerant by design: if a fetch fails, the
// updater keeps the previously stored figures instead of breaking the site.
import { inflateRawSync } from 'node:zlib';
import { parseCsv, toNumber } from './csv.mjs';
import { parseNseDate } from './nse.mjs';

const HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126 Safari/537.36',
  'Accept': 'application/json,text/csv,*/*',
  'Referer': 'https://www.nseindia.com/reports/fii-dii',
};

export const extrasUrls = {
  fiiDii: () => 'https://www.nseindia.com/api/fiidiiTradeReact',
  foBhavcopy: iso => `https://nsearchives.nseindia.com/content/fo/BhavCopy_NSE_FO_0_0_0_${iso.replaceAll('-', '')}_F_0000.csv.zip`,
};

// ---------- FII / DII ----------

// NSE returns: [{buyValue, category:'DII'|'FII/FPI', date:'23-Dec-2026',
// netValue, sellValue}, ...] with values in ₹ crore as strings.
export function parseFiiDii(payload) {
  const rows = Array.isArray(payload) ? payload : [];
  const pick = match => rows.find(r => match.test(String(r.category || '')));
  const fiiRow = pick(/FII|FPI/i);
  const diiRow = pick(/^DII$/i);
  if (!fiiRow || !diiRow) return null;
  const date = parseNseDate(fiiRow.date) || parseNseDate(diiRow.date);
  if (!date) return null;
  const side = r => ({
    buy: toNumber(r.buyValue),
    sell: toNumber(r.sellValue),
    net: toNumber(r.netValue),
  });
  const fii = side(fiiRow), dii = side(diiRow);
  if (fii.net === null || dii.net === null) return null;
  return { date, fii, dii };
}

export async function fetchFiiDii({ fetchImpl = fetch, log = () => {} } = {}) {
  try {
    const res = await fetchImpl(extrasUrls.fiiDii(), { headers: HEADERS, redirect: 'follow' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const entry = parseFiiDii(await res.json());
    if (!entry) throw new Error('Unexpected FII/DII payload');
    log(`[update] FII/DII ${entry.date}: FII net ₹${entry.fii.net} cr, DII net ₹${entry.dii.net} cr`);
    return entry;
  } catch (err) {
    log(`[update] FII/DII fetch failed (${err.message}); keeping stored history`);
    return null;
  }
}

// History entries: {date, fii:{buy,sell,net}, dii:{buy,sell,net}} — buy/sell
// may be null for seeded older sessions where only the net figure is known.
export function mergeFiiHistory(history, entry, cap = 160) {
  const byDate = new Map((Array.isArray(history) ? history : [])
    .filter(h => h && h.date && h.fii && h.dii)
    .map(h => [h.date, h]));
  if (entry) byDate.set(entry.date, entry);
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date)).slice(-cap);
}

function streakOf(history, key) {
  if (!history.length) return { sessions: 0, direction: 'flat' };
  const sign = Math.sign(history.at(-1)[key].net || 0);
  if (!sign) return { sessions: 1, direction: 'flat' };
  let n = 0;
  for (let i = history.length - 1; i >= 0; i--) {
    if (Math.sign(history[i][key].net || 0) !== sign) break;
    n++;
  }
  return { sessions: n, direction: sign > 0 ? 'buying' : 'selling' };
}

export function buildSmartMoney(history) {
  const rows = mergeFiiHistory(history, null);
  if (!rows.length) return null;
  const latest = rows.at(-1);
  const last10 = rows.slice(-10);
  const sum = (list, key) => Math.round(list.reduce((a, h) => a + (h[key].net || 0), 0) * 100) / 100;
  const monthRows = rows.filter(h => h.date.slice(0, 7) === latest.date.slice(0, 7));
  // The month total is only honest if history reaches the month's first
  // sessions; require a stored session in the first week of the month.
  const monthComplete = monthRows.some(h => Number(h.date.slice(8, 10)) <= 7);
  return {
    date: latest.date,
    fii: latest.fii,
    dii: latest.dii,
    history: last10.map(h => ({ date: h.date, fiiNet: h.fii.net, diiNet: h.dii.net })),
    sessionsOnRecord: rows.length,
    recent: { sessions: last10.length, fiiNet: sum(last10, 'fii'), diiNet: sum(last10, 'dii') },
    month: monthComplete
      ? { label: latest.date.slice(0, 7), sessions: monthRows.length, fiiNet: sum(monthRows, 'fii'), diiNet: sum(monthRows, 'dii') }
      : null,
    fiiStreak: streakOf(rows, 'fii'),
    diiStreak: streakOf(rows, 'dii'),
    fiiBuyingDays: last10.filter(h => h.fii.net > 0).length,
    diiBuyingDays: last10.filter(h => h.dii.net > 0).length,
    source: 'NSE provisional FII/FPI and DII cash-market activity (₹ crore). Figures can be revised after custodian confirmation.',
  };
}

// ---------- Nifty Options (F&O bhavcopy) ----------

// Minimal ZIP reader: finds the first .csv entry via the central directory
// and inflates it. NSE's F&O bhavcopy zip contains exactly one CSV.
export function unzipFirstCsv(buffer) {
  const buf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 65536); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('Not a zip file (no end-of-central-directory)');
  const entries = buf.readUInt16LE(eocd + 10);
  let off = buf.readUInt32LE(eocd + 16);
  for (let n = 0; n < entries; n++) {
    if (buf.readUInt32LE(off) !== 0x02014b50) throw new Error('Bad zip central directory');
    const method = buf.readUInt16LE(off + 10);
    const compSize = buf.readUInt32LE(off + 20);
    const nameLen = buf.readUInt16LE(off + 28);
    const extraLen = buf.readUInt16LE(off + 30);
    const commentLen = buf.readUInt16LE(off + 32);
    const localOff = buf.readUInt32LE(off + 42);
    const name = buf.toString('utf8', off + 46, off + 46 + nameLen);
    if (/\.csv$/i.test(name)) {
      if (buf.readUInt32LE(localOff) !== 0x04034b50) throw new Error('Bad zip local header');
      const lNameLen = buf.readUInt16LE(localOff + 26);
      const lExtraLen = buf.readUInt16LE(localOff + 28);
      const dataStart = localOff + 30 + lNameLen + lExtraLen;
      const comp = buf.subarray(dataStart, dataStart + compSize);
      const raw = method === 0 ? comp : method === 8 ? inflateRawSync(comp) : null;
      if (!raw) throw new Error(`Unsupported zip compression method ${method}`);
      return raw.toString('utf8');
    }
    off += 46 + nameLen + extraLen + commentLen;
  }
  throw new Error('Zip contains no CSV entry');
}

// Build the Nifty nearest-expiry options summary from F&O bhavcopy CSV text.
// Returns null when the file has no usable NIFTY index-option rows.
export function buildNiftyOptions(csvText, { symbol = 'NIFTY' } = {}) {
  const rows = parseCsv(csvText).filter(r =>
    (r.TckrSymb || '').trim() === symbol &&
    (r.FinInstrmTp || '').trim() === 'IDO' &&
    ['CE', 'PE'].includes((r.OptnTp || '').trim()));
  if (!rows.length) return null;
  const date = parseNseDate(rows[0].TradDt);
  if (!date) return null;
  const expiries = [...new Set(rows.map(r => parseNseDate(r.XpryDt)).filter(Boolean))].sort();
  const expiry = expiries.find(e => e >= date) || expiries.at(-1);
  if (!expiry) return null;

  const byStrike = new Map();
  let spot = null;
  for (const r of rows) {
    if (parseNseDate(r.XpryDt) !== expiry) continue;
    const strike = toNumber(r.StrkPric);
    const oi = toNumber(r.OpnIntrst);
    if (strike === null || oi === null) continue;
    spot = spot ?? toNumber(r.UndrlygPric);
    const a = byStrike.get(strike) || { strike, callOi: 0, putOi: 0, callChngOi: 0, putChngOi: 0 };
    const chng = toNumber(r.ChngInOpnIntrst) || 0;
    if (r.OptnTp.trim() === 'CE') { a.callOi += oi; a.callChngOi += chng; }
    else { a.putOi += oi; a.putChngOi += chng; }
    byStrike.set(strike, a);
  }
  const strikes = [...byStrike.values()].sort((a, b) => a.strike - b.strike);
  if (!strikes.length || !spot) return null;

  const totalCallOi = strikes.reduce((a, s) => a + s.callOi, 0);
  const totalPutOi = strikes.reduce((a, s) => a + s.putOi, 0);
  if (!totalCallOi) return null;
  const callWall = strikes.reduce((best, s) => (s.callOi > best.callOi ? s : best));
  const putWall = strikes.reduce((best, s) => (s.putOi > best.putOi ? s : best));
  const callAdd = strikes.reduce((best, s) => (s.callChngOi > best.callChngOi ? s : best));
  const putAdd = strikes.reduce((best, s) => (s.putChngOi > best.putChngOi ? s : best));
  // Max pain: expiry price at which option writers pay out the least.
  let maxPain = strikes[0].strike, bestPain = Infinity;
  for (const { strike: s } of strikes) {
    let pain = 0;
    for (const k of strikes) {
      if (s > k.strike) pain += (s - k.strike) * k.callOi;
      else if (s < k.strike) pain += (k.strike - s) * k.putOi;
    }
    if (pain < bestPain) { bestPain = pain; maxPain = s; }
  }
  // Display window: ATM ±300 in the file's own strike steps, plus the two
  // walls when they sit outside the window so the picture stays honest.
  const atm = strikes.reduce((best, s) =>
    Math.abs(s.strike - spot) < Math.abs(best.strike - spot) ? s : best).strike;
  const shown = new Map(strikes.filter(s => Math.abs(s.strike - atm) <= 300).map(s => [s.strike, s]));
  shown.set(callWall.strike, callWall);
  shown.set(putWall.strike, putWall);
  return {
    date,
    expiry,
    spot,
    atm,
    pcr: Math.round((totalPutOi / totalCallOi) * 100) / 100,
    maxPain,
    totalCallOi,
    totalPutOi,
    callWall: { strike: callWall.strike, oi: callWall.callOi, chngOi: callWall.callChngOi },
    putWall: { strike: putWall.strike, oi: putWall.putOi, chngOi: putWall.putChngOi },
    biggestCallAdd: { strike: callAdd.strike, chngOi: callAdd.callChngOi },
    biggestPutAdd: { strike: putAdd.strike, chngOi: putAdd.putChngOi },
    strikes: [...shown.values()].sort((a, b) => a.strike - b.strike),
    source: 'NSE F&O bhavcopy, nearest Nifty expiry. End-of-day open interest, not live.',
  };
}

export async function fetchNiftyOptions(iso, { fetchImpl = fetch, log = () => {} } = {}) {
  try {
    const res = await fetchImpl(extrasUrls.foBhavcopy(iso), { headers: HEADERS, redirect: 'follow' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const options = buildNiftyOptions(unzipFirstCsv(Buffer.from(await res.arrayBuffer())));
    if (!options) throw new Error('No NIFTY option rows in F&O bhavcopy');
    if (options.date !== iso) throw new Error(`F&O bhavcopy date ${options.date} != requested ${iso}`);
    log(`[update] Nifty options ${options.date}: expiry ${options.expiry}, PCR ${options.pcr}, max pain ${options.maxPain}, call wall ${options.callWall.strike}, put wall ${options.putWall.strike}`);
    return options;
  } catch (err) {
    log(`[update] Nifty options fetch failed for ${iso} (${err.message}); keeping stored figures`);
    return null;
  }
}
