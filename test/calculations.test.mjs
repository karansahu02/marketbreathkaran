import test from 'node:test';
import assert from 'node:assert/strict';
import {
  periodReturn, assignRs, movingAverage, distanceFrom52WeekHigh,
  averageDailyRangePct, averageTurnoverCr, isBurst, burstWithinLast5, buildSnapshot,
} from '../scripts/lib/calculations.mjs';

// Fixture data only — invented numbers for testing formulas, NOT market data.
const row = (close, high = close, low = close, volume = 1000, turnoverLacs = 5000) => [close, high, low, volume, turnoverLacs];

test('periodReturn uses exact boundary session and null on missing boundary', () => {
  const closes = [100, 101, 102, 103, 104, 110]; // 5 sessions ago = 100
  assert.ok(Math.abs(periodReturn(closes, 5) - 10) < 1e-9);
  assert.equal(periodReturn([null, 101, 102, 103, 104, 110], 5), null);
  assert.equal(periodReturn([100, 110], 5), null);
});

test('RS percentile: weakest 1, strongest 99, missing stays null', () => {
  const stocks = [{ r1w: -5 }, { r1w: 0 }, { r1w: 10 }, { r1w: null }];
  assignRs(stocks, 'r1w', 'rs1w');
  assert.deepEqual(stocks.map(s => s.rs1w), [1, 50, 99, null]);
});

test('MA50 needs at least 45 closes', () => {
  assert.equal(movingAverage(Array(44).fill(10), 50, 45), null);
  assert.equal(movingAverage(Array(50).fill(10), 50, 45), 10);
});

test('52w high distance needs 100 highs and is <= 0', () => {
  assert.equal(distanceFrom52WeekHigh(90, Array(99).fill(100)), null);
  assert.ok(Math.abs(distanceFrom52WeekHigh(90, Array(253).fill(100)) + 10) < 1e-9);
  assert.equal(distanceFrom52WeekHigh(100, Array(253).fill(100)), 0);
});

test('ADR and turnover use last 20, need 15', () => {
  const rows = Array.from({ length: 20 }, () => row(100, 103, 99, 1000, 25000)); // range 4%, turnover 250cr
  assert.equal(averageDailyRangePct(rows), 4);
  assert.equal(averageTurnoverCr(rows), 250);
  assert.equal(averageDailyRangePct(rows.slice(0, 14)), null);
  assert.equal(averageTurnoverCr(rows.slice(0, 14)), null);
});

test('burst needs >=+4% close AND higher volume; burst5d scans last 5', () => {
  const rows = [row(100, 100, 100, 1000), row(104, 104, 104, 1001)];
  assert.equal(isBurst(rows), true);
  assert.equal(isBurst([row(100, 100, 100, 1000), row(104, 104, 104, 1000)]), false); // volume not higher
  assert.equal(isBurst([row(100, 100, 100, 1000), row(103.9, 104, 104, 2000)]), false); // move too small
  const older = [row(100, 100, 100, 1000), row(105, 105, 105, 2000),
    row(105), row(105), row(105), row(105), row(105), row(105)];
  assert.equal(burstWithinLast5(older), false); // burst was 6 sessions ago
  assert.equal(burstWithinLast5(older.slice(0, 6)), true);
});

test('buildSnapshot: excess inputs, outperformCount, composite, ranking', () => {
  const sessions = Array.from({ length: 130 }, (_, i) => `2026-01-${String(i + 1).padStart(3, '0')}`);
  const flat = v => sessions.map(() => v);
  const rising = sessions.map((_, i) => 100 + i); // ends 229
  const stockRows = {
    AAA: rising.map(c => row(c, c, c, 2000, 10000)),
    BBB: flat(50).map(c => row(c)),
    CCC: sessions.map((_, i) => i === 3 ? null : row(80)), // missing 6M boundary (126 ago = index 3)
  };
  const snap = buildSnapshot({
    sessions,
    constituents: [
      { symbol: 'AAA', company: 'A Ltd', industry: 'Test' },
      { symbol: 'BBB', company: 'B Ltd', industry: 'Test' },
      { symbol: 'CCC', company: 'C Ltd', industry: 'Test' },
    ],
    stockRows,
    indexCloses: { 'Nifty 500': flat(1000), 'Nifty Pharma': rising },
    indexMeta: { 'Nifty 500': 'Broad', 'Nifty Pharma': 'Sectoral' },
    generatedAt: '2026-01-01T00:00:00Z',
  });
  assert.equal(snap.status, 'ready');
  assert.equal(snap.benchmark.r1w, 0);
  const aaa = snap.stocks.find(s => s.symbol === 'AAA');
  const ccc = snap.stocks.find(s => s.symbol === 'CCC');
  assert.equal(aaa.outperformCount, 4);
  assert.equal(ccc.r6m, null); // missing boundary → null, never estimated
  assert.equal(snap.stocks[0].symbol, 'AAA'); // ranked first by composite
  assert.ok(aaa.composite > 90 && aaa.composite <= 111);
  assert.equal(snap.coverage.withR6m, 2);
  assert.equal(snap.indices[0].name, 'Nifty Pharma'); // meanExcess ranking
});

test('buildSnapshot attaches index constituents and coverage count', () => {
  const sessions = Array.from({ length: 130 }, (_, i) => `s${i}`);
  const flat = v => sessions.map(() => v);
  const snap = buildSnapshot({
    sessions,
    constituents: [{ symbol: 'AAA', company: 'A Ltd', industry: 'Test' }],
    stockRows: { AAA: flat(100).map(c => row(c)) },
    indexCloses: { 'Nifty 500': flat(1000), 'Nifty Pharma': flat(500), 'Nifty Bank': flat(600) },
    indexMeta: { 'Nifty 500': 'Broad', 'Nifty Pharma': 'Sectoral', 'Nifty Bank': 'Sectoral' },
    indexConstituents: { 'Nifty Pharma': ['AAA', 'ZZZ'] },
    generatedAt: '2026-01-01T00:00:00Z',
  });
  assert.deepEqual(snap.indices.find(i => i.name === 'Nifty Pharma').constituents, ['AAA', 'ZZZ']);
  assert.equal(snap.indices.find(i => i.name === 'Nifty Bank').constituents, undefined);
  assert.equal(snap.coverage.indicesWithConstituents, 1);
});
