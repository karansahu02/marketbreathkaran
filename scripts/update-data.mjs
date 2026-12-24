#!/usr/bin/env node
/**
 * karan_marketbreath daily updater.
 *
 * - First run: backfills about 269 trading sessions from official NSE archives.
 * - Later runs: fetches only sessions after the last stored one, repairs history
 *   for newly-added constituents, trims to a rolling 269 sessions, and rebuilds
 *   public/data/snapshot.json.
 * - Weekends/holidays/not-yet-published files are skipped. On a hard failure the
 *   script exits non-zero BEFORE writing anything, so a good snapshot is never
 *   overwritten by a bad run.
 *
 * Usage: node scripts/update-data.mjs [--target-sessions 269] [--today YYYY-MM-DD]
 */
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fetchCsv, parseConstituents, parseBhavcopy, parseIndexClose, fetchIndexConstituents, fetchFnoSymbols, nseUrls, MissingFileError } from './lib/nse.mjs';
import { buildSnapshot } from './lib/calculations.mjs';
import { fetchFiiDii, mergeFiiHistory, buildSmartMoney, fetchNiftyOptions } from './lib/market-extras.mjs';
import { INDEX_META, INDEX_CONSTITUENT_SLUGS } from './lib/indices.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SESSIONS_DIR = path.join(ROOT, 'data', 'sessions');
const CONSTITUENTS_FILE = path.join(ROOT, 'data', 'constituents.json');
const SNAPSHOT_FILE = path.join(ROOT, 'public', 'data', 'snapshot.json');
const FII_HISTORY_FILE = path.join(ROOT, 'data', 'fii-dii-history.json');
const NIFTY_OPTIONS_FILE = path.join(ROOT, 'data', 'nifty-options.json');

const args = process.argv.slice(2);
const argValue = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const TARGET_SESSIONS = Number(argValue('--target-sessions', '269'));

export function todayInIst(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}
const isoAddDays = (iso, days) => {
  const d = new Date(iso + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};
const isWeekend = iso => [0, 6].includes(new Date(iso + 'T00:00:00Z').getUTCDay());

async function readJson(file, fallback = null) {
  try { return JSON.parse(await fs.readFile(file, 'utf8')); }
  catch { return fallback; }
}
async function writeJsonAtomic(file, value) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const tmp = file + '.tmp';
  await fs.writeFile(tmp, JSON.stringify(value) + '\n');
  await fs.rename(tmp, file);
}
async function listStoredSessions() {
  try {
    const names = await fs.readdir(SESSIONS_DIR);
    return names.filter(n => /^\d{4}-\d{2}-\d{2}\.json$/.test(n)).map(n => n.slice(0, 10)).sort();
  } catch { return []; }
}

// Fetch one session. Returns null when NSE has no file for that date
// (weekend/holiday/not published yet). Throws on hard failures.
async function fetchSession(iso, wantedSymbols) {
  let bhavText, indexText;
  try {
    [bhavText, indexText] = await Promise.all([
      fetchCsv(nseUrls.bhavcopy(iso)),
      fetchCsv(nseUrls.indexClose(iso)),
    ]);
  } catch (err) {
    if (err instanceof MissingFileError) return null;
    throw err;
  }
  try {
    const bhav = parseBhavcopy(bhavText, wantedSymbols, iso);
    const idx = parseIndexClose(indexText, iso);
    return { date: iso, stocks: bhav.stocks, indices: idx.indices };
  } catch (err) {
    if (err instanceof MissingFileError) return null;
    throw err;
  }
}

async function mapWithConcurrency(items, limit, fn) {
  const results = new Array(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i], i);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

export async function runUpdate({ today = argValue('--today', todayInIst()), log = console.log } = {}) {
  log(`[update] Today (IST): ${today}; target history: ${TARGET_SESSIONS} sessions`);

  // 1) Constituents first — if this fails we abort before touching any file.
  const constituents = parseConstituents(await fetchCsv(nseUrls.constituents()));
  const wanted = new Set(constituents.map(c => c.symbol));
  const previousConstituents = await readJson(CONSTITUENTS_FILE, []);
  const constituentsChanged = JSON.stringify(previousConstituents) !== JSON.stringify(constituents);
  log(`[update] Constituents: ${constituents.length}${constituentsChanged ? ' (changed)' : ''}`);

  // 2) Work out which dates to fetch.
  const stored = await listStoredSessions();
  const storedSet = new Set(stored);
  let candidateDates = [];
  if (stored.length < TARGET_SESSIONS) {
    // Backfill (or top up): walk backwards over ~450 calendar days.
    for (let i = 0; i < 460 && candidateDates.length < (TARGET_SESSIONS - stored.length) + 90; i++) {
      const iso = isoAddDays(today, -i);
      if (!isWeekend(iso) && !storedSet.has(iso)) candidateDates.push(iso);
    }
    log(`[update] Backfill mode: ${stored.length} stored, probing up to ${candidateDates.length} dates`);
  } else {
    for (let iso = isoAddDays(stored.at(-1), 1); iso <= today; iso = isoAddDays(iso, 1)) {
      if (!isWeekend(iso)) candidateDates.push(iso);
    }
    log(`[update] Incremental mode: last stored ${stored.at(-1)}, ${candidateDates.length} new date(s) to check`);
  }

  // 3) Fetch sessions (missing/holiday → null). Hard failure aborts before writes.
  const fetched = (await mapWithConcurrency(candidateDates, 6, iso => fetchSession(iso, wanted)))
    .filter(Boolean)
    .sort((a, b) => a.date.localeCompare(b.date));
  log(`[update] Fetched ${fetched.length} session(s)${fetched.length ? `: ${fetched[0].date} … ${fetched.at(-1).date}` : ''}`);

  // Merge with stored sessions, trim to rolling window.
  const sessionData = new Map();
  for (const iso of stored) sessionData.set(iso, await readJson(path.join(SESSIONS_DIR, iso + '.json')));
  for (const s of fetched) sessionData.set(s.date, s);
  let sessions = [...sessionData.keys()].sort();
  const trimmed = sessions.slice(0, Math.max(0, sessions.length - TARGET_SESSIONS));
  sessions = sessions.slice(-TARGET_SESSIONS);

  if (!sessions.length) throw new Error('No sessions available after fetch — refusing to write an empty snapshot.');

  // 4) Repair: constituents with too little history (e.g. newly added to the
  // index) get their missing sessions refetched and merged symbol-by-symbol.
  const observations = symbol => sessions.filter(iso => sessionData.get(iso)?.stocks?.[symbol]).length;
  const needRepair = constituents.map(c => c.symbol).filter(sym => observations(sym) < Math.min(200, sessions.length - 5));
  const repairedDates = new Set();
  if (needRepair.length && stored.length >= 100) {
    log(`[update] Repairing history for ${needRepair.length} symbol(s): ${needRepair.slice(0, 10).join(', ')}${needRepair.length > 10 ? '…' : ''}`);
    const repairSet = new Set(needRepair);
    const missingDates = sessions.filter(iso => needRepair.some(sym => !sessionData.get(iso)?.stocks?.[sym]));
    const refetched = await mapWithConcurrency(missingDates, 6, iso => fetchSession(iso, repairSet));
    refetched.forEach((s, i) => {
      if (!s) return;
      const iso = missingDates[i];
      const existing = sessionData.get(iso);
      let changed = false;
      for (const sym of needRepair) {
        if (s.stocks[sym] && !existing.stocks[sym]) { existing.stocks[sym] = s.stocks[sym]; changed = true; }
      }
      if (changed) repairedDates.add(iso);
    });
  }

  // 5) Build + validate snapshot in memory before writing anything.
  const stockRows = {};
  for (const { symbol } of constituents) {
    stockRows[symbol] = sessions.map(iso => sessionData.get(iso)?.stocks?.[symbol] || null);
  }
  const indexCloses = {};
  for (const name of Object.keys(INDEX_META)) {
    const closes = sessions.map(iso => sessionData.get(iso)?.indices?.[name] ?? null);
    if (closes.some(v => v !== null)) indexCloses[name] = closes;
  }
  // Index constituent lists (for click-an-index → its stocks). Failure-tolerant:
  // a failed CSV skips that index; if a previous snapshot had its list, keep
  // that rather than dropping the feature because of one bad fetch.
  const previousSnapshot = await readJson(SNAPSHOT_FILE, null);
  const previousIndexConstituents = Object.fromEntries(
    (previousSnapshot?.indices || []).filter(i => i.constituents?.length).map(i => [i.name, i.constituents]));
  const fetchedIndexConstituents = await fetchIndexConstituents(
    Object.fromEntries(Object.entries(INDEX_CONSTITUENT_SLUGS).filter(([name]) => name !== 'Nifty 500')),
    { log });
  const indexConstituents = { ...previousIndexConstituents, ...fetchedIndexConstituents,
    'Nifty 500': constituents.map(c => c.symbol) };
  log(`[update] Index constituent lists: ${Object.keys(indexConstituents).length} indices`);
  const indexConstituentsChanged = JSON.stringify(previousIndexConstituents) !== JSON.stringify(indexConstituents);
  const fetchedFno = await fetchFnoSymbols({ log });
  const fnoStocks = fetchedFno.length ? fetchedFno : (previousSnapshot?.fnoStocks || []);
  const fnoChanged = JSON.stringify(previousSnapshot?.fnoStocks || []) !== JSON.stringify(fnoStocks);
  const snapshot = buildSnapshot({ sessions, constituents, stockRows, indexCloses, indexMeta: INDEX_META, indexConstituents, fnoStocks });
  if (snapshot.coverage.stocksRanked < 400) {
    throw new Error(`Snapshot validation failed: only ${snapshot.coverage.stocksRanked} stocks ranked — refusing to overwrite.`);
  }

  // 5b) Extras: Smart Money (FII/DII) + Nifty Options EOD. Failure-tolerant:
  // a failed fetch keeps the previously stored figures, never blocks the
  // main snapshot. FII/DII provisional figures sometimes publish after the
  // 6:45 pm run, so a later run the same evening picks them up — that is
  // why extras changes alone also count as a data change below.
  const storedFiiHistory = await readJson(FII_HISTORY_FILE, []);
  const fiiHistory = mergeFiiHistory(storedFiiHistory, await fetchFiiDii({ log }));
  const smartMoney = buildSmartMoney(fiiHistory);
  if (smartMoney) snapshot.smartMoney = smartMoney;
  const storedOptions = await readJson(NIFTY_OPTIONS_FILE, null);
  const niftyOptions = storedOptions?.date === snapshot.asOf
    ? storedOptions
    : (await fetchNiftyOptions(snapshot.asOf, { log })) || storedOptions;
  if (niftyOptions) snapshot.niftyOptions = niftyOptions;
  const extrasChanged =
    JSON.stringify(storedFiiHistory) !== JSON.stringify(fiiHistory) ||
    JSON.stringify(storedOptions) !== JSON.stringify(niftyOptions) ||
    JSON.stringify(previousSnapshot?.smartMoney || null) !== JSON.stringify(snapshot.smartMoney || null) ||
    JSON.stringify(previousSnapshot?.niftyOptions || null) !== JSON.stringify(snapshot.niftyOptions || null);

  const dataChanged = fetched.length > 0 || repairedDates.size > 0 || trimmed.length > 0 || constituentsChanged || indexConstituentsChanged || fnoChanged || extrasChanged
    || !previousSnapshot || previousSnapshot.asOf !== snapshot.asOf;
  if (!dataChanged) {
    log('[update] No new session and no constituent change — nothing to write (holiday/weekend/no-change).');
    return { changed: false, asOf: snapshot.asOf };
  }

  // 6) Write: new/repaired session files, delete trimmed, constituents, snapshot.
  for (const s of fetched) if (sessions.includes(s.date)) await writeJsonAtomic(path.join(SESSIONS_DIR, s.date + '.json'), s);
  for (const iso of repairedDates) await writeJsonAtomic(path.join(SESSIONS_DIR, iso + '.json'), sessionData.get(iso));
  for (const iso of trimmed) await fs.rm(path.join(SESSIONS_DIR, iso + '.json'), { force: true });
  if (constituentsChanged) await writeJsonAtomic(CONSTITUENTS_FILE, constituents);
  if (JSON.stringify(storedFiiHistory) !== JSON.stringify(fiiHistory)) await writeJsonAtomic(FII_HISTORY_FILE, fiiHistory);
  if (niftyOptions && JSON.stringify(storedOptions) !== JSON.stringify(niftyOptions)) await writeJsonAtomic(NIFTY_OPTIONS_FILE, niftyOptions);
  await writeJsonAtomic(SNAPSHOT_FILE, snapshot);
  log(`[update] Wrote snapshot as of ${snapshot.asOf}: ${snapshot.coverage.stocksRanked} stocks, ${snapshot.coverage.indicesRanked} indices, ${sessions.length} sessions.`);
  return { changed: true, asOf: snapshot.asOf };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  runUpdate().catch(err => {
    console.error('[update] FAILED — existing data left untouched.');
    console.error(err);
    process.exit(1);
  });
}
