export const PERIODS = [
  { key: 'r1w', label: '1W', sessions: 5 },
  { key: 'r1m', label: '1M', sessions: 21 },
  { key: 'r3m', label: '3M', sessions: 63 },
  { key: 'r6m', label: '6M', sessions: 126 },
];

const finite = v => typeof v === 'number' && Number.isFinite(v);
export const round = (v, d = 4) => finite(v) ? Math.round(v * 10 ** d) / 10 ** d : null;

// Exact boundary-date rule: if the close exactly N sessions ago is missing, return null (shown as —).
export function periodReturn(closes, sessionsAgo) {
  if (!Array.isArray(closes) || closes.length <= sessionsAgo) return null;
  const now = closes[closes.length - 1];
  const then = closes[closes.length - 1 - sessionsAgo];
  if (!finite(now) || !finite(then) || then === 0) return null;
  return (now / then - 1) * 100;
}

export function returnsFor(closes) {
  return Object.fromEntries(PERIODS.map(p => [p.key, periodReturn(closes, p.sessions)]));
}

// RS percentile 1–99. Ascending return order; weakest = 1, strongest = 99.
// Ties intentionally follow sort order (same behaviour as the original site).
export function assignRs(stocks, periodKey, rsKey) {
  const ranked = stocks.filter(s => finite(s[periodKey])).sort((a, b) => a[periodKey] - b[periodKey]);
  ranked.forEach((stock, i) => {
    stock[rsKey] = ranked.length === 1 ? 99 : Math.round(1 + 98 * i / (ranked.length - 1));
  });
  for (const stock of stocks) if (!finite(stock[periodKey])) stock[rsKey] = null;
}

export function movingAverage(values, window, minCount) {
  const slice = values.slice(-window).filter(finite);
  if (slice.length < minCount) return null;
  return slice.reduce((a, b) => a + b, 0) / slice.length;
}

export function distanceFrom52WeekHigh(close, highs) {
  const slice = highs.slice(-253).filter(finite);
  if (!finite(close) || slice.length < 100) return null;
  const high = Math.max(...slice);
  return high > 0 ? (close / high - 1) * 100 : null;
}

export function averageDailyRangePct(rows) {
  // rows: [close, high, low, volume, turnoverLacs], oldest → newest
  const values = rows.slice(-20)
    .filter(r => r && finite(r[0]) && finite(r[1]) && finite(r[2]) && r[0] !== 0)
    .map(r => (r[1] - r[2]) / r[0] * 100);
  if (values.length < 15) return null;
  return values.reduce((a, b) => a + b, 0) / values.length;
}

export function averageTurnoverCr(rows) {
  const values = rows.slice(-20).filter(r => r && finite(r[4])).map(r => r[4] / 100);
  if (values.length < 15) return null;
  return values.reduce((a, b) => a + b, 0) / values.length;
}

export function isBurst(rows, index = rows.length - 1) {
  if (index <= 0 || index >= rows.length) return false;
  const today = rows[index], prev = rows[index - 1];
  if (!today || !prev) return false;
  const [close, , , volume] = today;
  const [prevClose, , , prevVolume] = prev;
  if (![close, prevClose, volume, prevVolume].every(finite) || prevClose === 0) return false;
  return close >= prevClose * 1.04 && volume > prevVolume;
}

export function burstWithinLast5(rows) {
  for (let i = Math.max(1, rows.length - 5); i < rows.length; i++) {
    if (isBurst(rows, i)) return true;
  }
  return false;
}

export function compositeScore(stock) {
  const rs = ['rs1w', 'rs1m', 'rs3m', 'rs6m'].map(k => stock[k]).filter(finite);
  if (rs.length < 3) return null;
  return rs.reduce((a, b) => a + b, 0) / rs.length + 3 * stock.outperformCount;
}

/**
 * Build the public snapshot from aligned history.
 * sessions: ['YYYY-MM-DD', ...] oldest → newest
 * constituents: [{symbol, company, industry}]
 * stockRows: { SYMBOL: Array<[close,high,low,volume,turnoverLacs]|null> } aligned to sessions
 * indexCloses: { 'Nifty 500': Array<number|null> } aligned to sessions
 * indexMeta: { 'Nifty 500': 'Broad', ... }
 */
export function buildSnapshot({ sessions, constituents, stockRows, indexCloses, indexMeta = {}, indexConstituents = {}, fnoStocks = [], generatedAt = new Date().toISOString() }) {
  if (!sessions?.length) throw new Error('No sessions available');
  const benchmarkCloses = indexCloses['Nifty 500'];
  if (!benchmarkCloses || !finite(benchmarkCloses.at(-1))) throw new Error('Nifty 500 benchmark close is missing');
  const benchmarkReturns = returnsFor(benchmarkCloses);

  const indices = Object.entries(indexCloses)
    .filter(([, closes]) => finite(closes.at(-1)))
    .map(([name, closes]) => {
      const r = returnsFor(closes);
      const excesses = PERIODS.map(p => finite(r[p.key]) && finite(benchmarkReturns[p.key]) ? r[p.key] - benchmarkReturns[p.key] : null).filter(finite);
      return {
        name,
        category: indexMeta[name] || 'Index',
        close: round(closes.at(-1), 2),
        ...Object.fromEntries(PERIODS.map(p => [p.key, round(r[p.key])])),
        meanExcess: excesses.length ? round(excesses.reduce((a, b) => a + b, 0) / excesses.length) : null,
        // Constituent symbols (clickable index → its stocks). Omitted entirely
        // when NSE has no verified constituent file for this index.
        ...(Array.isArray(indexConstituents[name]) && indexConstituents[name].length
          ? { constituents: indexConstituents[name] } : {}),
      };
    })
    .sort((a, b) => (b.meanExcess ?? -Infinity) - (a.meanExcess ?? -Infinity));

  const stocks = constituents.map(({ symbol, company, industry }) => {
    const rows = stockRows[symbol] || sessions.map(() => null);
    const closes = rows.map(r => r ? r[0] : null);
    const highs = rows.map(r => r ? r[1] : null);
    const close = closes.at(-1);
    const prevClose = closes.at(-2);
    const r = returnsFor(closes);
    const outperformCount = PERIODS.filter(p => finite(r[p.key]) && finite(benchmarkReturns[p.key]) && r[p.key] > benchmarkReturns[p.key]).length;
    const ma50 = movingAverage(closes, 50, 45);
    return {
      symbol, company, industry,
      close: round(close, 2),
      dayChangePct: finite(close) && finite(prevClose) && prevClose !== 0 ? round((close / prevClose - 1) * 100) : null,
      ...Object.fromEntries(PERIODS.map(p => [p.key, round(r[p.key])])),
      outperformCount,
      above50dma: finite(close) && finite(ma50) ? close > ma50 : null,
      dist52wHighPct: round(distanceFrom52WeekHigh(close, highs)),
      adrPct: round(averageDailyRangePct(rows)),
      avgTurnoverCr: round(averageTurnoverCr(rows)),
      burstToday: isBurst(rows),
      burst5d: burstWithinLast5(rows),
    };
  }).filter(s => finite(s.close));

  for (const p of PERIODS) assignRs(stocks, p.key, 'rs' + p.key.slice(1));
  for (const stock of stocks) stock.composite = round(compositeScore(stock), 2);
  stocks.sort((a, b) => (b.composite ?? -Infinity) - (a.composite ?? -Infinity));

  return {
    schemaVersion: 1,
    status: 'ready',
    siteName: 'karan_marketbreath',
    asOf: sessions.at(-1),
    generatedAt,
    source: 'Official NSE archives: Nifty 500 constituents, equity bhavcopy (sec_bhavdata_full), index closes (ind_close_all). End-of-day, unadjusted prices.',
    benchmark: {
      name: 'Nifty 500',
      close: round(benchmarkCloses.at(-1), 2),
      ...Object.fromEntries(PERIODS.map(p => [p.key, round(benchmarkReturns[p.key])])),
    },
    coverage: {
      constituents: constituents.length,
      stocksRanked: stocks.length,
      indicesRanked: indices.length,
      indicesWithConstituents: indices.filter(i => i.constituents?.length).length,
      sessions: sessions.length,
      withR1w: stocks.filter(s => finite(s.r1w)).length,
      withR1m: stocks.filter(s => finite(s.r1m)).length,
      withR3m: stocks.filter(s => finite(s.r3m)).length,
      withR6m: stocks.filter(s => finite(s.r6m)).length,
    },
    indices,
    fnoStocks,
    stocks,
  };
}
