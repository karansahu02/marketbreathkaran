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

// EMA series aligned to closes. Missing closes carry the previous EMA forward;
// values before the first real close stay null.
export function emaSeries(closes, period) {
  const k = 2 / (period + 1);
  let ema = null;
  return closes.map(close => {
    if (!finite(close)) return ema;
    ema = ema === null ? close : close * k + ema * (1 - k);
    return ema;
  });
}

// Karan's trend rule: price above a rising 10 EMA > 21 EMA > 50 EMA stack.
// Needs enough history for the 50 EMA to mean something.
export function emaStackInfo(rows) {
  const closes = rows.map(r => r ? r[0] : null);
  const finiteCloses = closes.filter(finite).length;
  const close = closes.at(-1);
  if (!finite(close) || finiteCloses < 70) return { ema10DistPct: null, emaStack: null };
  const e10 = emaSeries(closes, 10), e21 = emaSeries(closes, 21), e50 = emaSeries(closes, 50);
  const rising = s => finite(s.at(-1)) && finite(s.at(-6)) && s.at(-1) > s.at(-6);
  return {
    ema10DistPct: finite(e10.at(-1)) && e10.at(-1) !== 0 ? (close / e10.at(-1) - 1) * 100 : null,
    emaStack: close > e10.at(-1) && e10.at(-1) > e21.at(-1) && e21.at(-1) > e50.at(-1) && rising(e10) && rising(e21),
  };
}

// Tightness measured against the stock's own ADR: 15-session high-low range %
// divided by ADR %. About 3.5 or lower counted as tight in the backtest study.
export function tightnessRatio(rows, adrPct) {
  const close = rows.at(-1)?.[0];
  const slice = rows.slice(-15).filter(r => r && finite(r[1]) && finite(r[2]));
  if (!finite(close) || close === 0 || !finite(adrPct) || adrPct === 0 || slice.length < 13) return null;
  const rangePct = (Math.max(...slice.map(r => r[1])) - Math.min(...slice.map(r => r[2]))) / close * 100;
  return rangePct / adrPct;
}

// Volume dry-up: average volume of the last 5 sessions vs the last 50.
// Below 0.8 means recent volume has dried up versus its normal level.
export function volumeDryRatio(rows) {
  const vols = rows.map(r => r ? r[3] : null);
  const avg = (slice, minCount) => {
    const v = slice.filter(finite);
    return v.length >= minCount ? v.reduce((a, b) => a + b, 0) / v.length : null;
  };
  const recent = avg(vols.slice(-5), 4), normal = avg(vols.slice(-50), 40);
  return finite(recent) && finite(normal) && normal !== 0 ? recent / normal : null;
}

// Higher lows in the base: the lowest low of the last 5 sessions is above
// the lowest low of the 5 sessions before that (Qullamaggie-style base).
export function higherLows(rows) {
  const lows = rows.slice(-10).map(r => r ? r[2] : null);
  if (lows.length < 10 || !lows.every(finite)) return null;
  return Math.min(...lows.slice(5)) > Math.min(...lows.slice(0, 5));
}

export function medianTurnoverCr(rows) {
  const values = rows.slice(-20).filter(r => r && finite(r[4])).map(r => r[4] / 100).sort((a, b) => a - b);
  if (values.length < 15) return null;
  const mid = Math.floor(values.length / 2);
  return values.length % 2 ? values[mid] : (values[mid - 1] + values[mid]) / 2;
}

// Setup quality for ranking the Tight Watchlist: dry volume and a calm
// pullback zone near the 10 EMA rank first, not the biggest past return.
export function watchlistQuality(stock) {
  let score = 0;
  if (finite(stock.volumeDryRatio)) score += stock.volumeDryRatio < 0.8 ? 2 : stock.volumeDryRatio < 1 ? 1 : 0;
  if (finite(stock.ema10DistPct)) score += stock.ema10DistPct >= 0 && stock.ema10DistPct <= 3 ? 2 : stock.ema10DistPct <= 5 ? 1 : 0;
  if (finite(stock.tightRatio) && stock.tightRatio <= 3) score += 1;
  return score;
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
        // Last 30 closes for the small trend line on index cards.
        spark: closes.filter(finite).slice(-30).map(v => round(v, 2)),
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
    const adrPct = averageDailyRangePct(rows);
    const emaInfo = emaStackInfo(rows);
    return {
      symbol, company, industry,
      close: round(close, 2),
      dayChangePct: finite(close) && finite(prevClose) && prevClose !== 0 ? round((close / prevClose - 1) * 100) : null,
      ...Object.fromEntries(PERIODS.map(p => [p.key, round(r[p.key])])),
      outperformCount,
      above50dma: finite(close) && finite(ma50) ? close > ma50 : null,
      dist52wHighPct: round(distanceFrom52WeekHigh(close, highs)),
      adrPct: round(adrPct),
      avgTurnoverCr: round(averageTurnoverCr(rows)),
      medianTurnoverCr: round(medianTurnoverCr(rows)),
      ema10DistPct: round(emaInfo.ema10DistPct),
      emaStack: emaInfo.emaStack,
      tightRatio: round(tightnessRatio(rows, adrPct)),
      volumeDryRatio: round(volumeDryRatio(rows)),
      higherLows: higherLows(rows),
      watchlist: false,
      watchlistRank: null,
      qullamaggie: false,
      qullamaggieRank: null,
      burstToday: isBurst(rows),
      burst5d: burstWithinLast5(rows),
    };
  }).filter(s => finite(s.close));

  for (const p of PERIODS) assignRs(stocks, p.key, 'rs' + p.key.slice(1));
  for (const stock of stocks) stock.composite = round(compositeScore(stock), 2);

  // Tight Watchlist (study list, not a buy list). Rule from the entry-timing
  // backtest: 6M leader (RS 80+) near its 52-week high, liquid, price above a
  // rising 10 > 21 > 50 EMA stack, ADR 4%+, and a tight 15-session base
  // (range <= about 3.5x its own ADR). Ranked by setup quality, capped at 6 (two rows of three cards).
  const watchlist = stocks.filter(s =>
    finite(s.rs6m) && s.rs6m >= 80 &&
    finite(s.dist52wHighPct) && s.dist52wHighPct >= -15 &&
    finite(s.medianTurnoverCr) && s.medianTurnoverCr > 5 &&
    s.emaStack === true &&
    finite(s.adrPct) && s.adrPct >= 4 &&
    finite(s.tightRatio) && s.tightRatio <= 3.5)
    .sort((a, b) => watchlistQuality(b) - watchlistQuality(a)
      || a.tightRatio - b.tightRatio || b.rs6m - a.rs6m)
    .slice(0, 6);
  watchlist.forEach((stock, i) => { stock.watchlist = true; stock.watchlistRank = i + 1; });

  // Qullamaggie (India-adapted) study list, not a buy list. His US rules:
  // top gainer scans (1M/3M/6M), high ADR, liquid, tight base with higher
  // lows surfing a rising 10/20-day average, buy the breakout, never chase.
  // India adaptation: RS 90+ in any of 1M/3M/6M (his top ~7% is RS 93+;
  // RS 90 keeps a usable Nifty 500 list), ADR 4%+ (his 5-6% leaves almost
  // no liquid Indian names), median turnover Rs 10 crore/day or more,
  // within 15% of the 52-week high, price above a rising 10 > 21 > 50 EMA
  // stack but not extended (no more than one ADR above the 10 EMA), tight
  // 15-session base (<= 3.5x ADR) with higher lows, and not already up more
  // than two-thirds of its ADR today (that would be chasing tomorrow).
  // Ranked by setup quality, capped at 9 (three rows of three cards).
  const qullamaggie = stocks.filter(s =>
    [s.rs1m, s.rs3m, s.rs6m].some(rs => finite(rs) && rs >= 90) &&
    finite(s.adrPct) && s.adrPct >= 4 &&
    finite(s.medianTurnoverCr) && s.medianTurnoverCr >= 10 &&
    finite(s.dist52wHighPct) && s.dist52wHighPct >= -15 &&
    s.emaStack === true &&
    finite(s.ema10DistPct) && s.ema10DistPct >= 0 && s.ema10DistPct <= s.adrPct &&
    finite(s.tightRatio) && s.tightRatio <= 3.5 &&
    s.higherLows === true &&
    finite(s.dayChangePct) && s.dayChangePct <= (2 / 3) * s.adrPct)
    .sort((a, b) => watchlistQuality(b) - watchlistQuality(a)
      || Math.max(b.rs1m ?? 0, b.rs3m ?? 0, b.rs6m ?? 0) - Math.max(a.rs1m ?? 0, a.rs3m ?? 0, a.rs6m ?? 0)
      || a.tightRatio - b.tightRatio)
    .slice(0, 9);
  qullamaggie.forEach((stock, i) => { stock.qullamaggie = true; stock.qullamaggieRank = i + 1; });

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
      spark: benchmarkCloses.filter(finite).slice(-30).map(v => round(v, 2)),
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
      watchlistCount: watchlist.length,
      qullamaggieCount: qullamaggie.length,
    },
    indices,
    fnoStocks,
    stocks,
  };
}
