import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deflateRawSync } from 'node:zlib';
import {
  parseFiiDii, mergeFiiHistory, buildSmartMoney,
  unzipFirstCsv, buildNiftyOptions,
} from '../scripts/lib/market-extras.mjs';

test('parseFiiDii reads the NSE payload shape', () => {
  const entry = parseFiiDii([
    { buyValue: '12905.22', category: 'DII', date: '23-Dec-2026', netValue: '160.5', sellValue: '12744.72' },
    { buyValue: '10367.89', category: 'FII/FPI', date: '23-Dec-2026', netValue: '14.33', sellValue: '10353.56' },
  ]);
  assert.equal(entry.date, '2026-12-23');
  assert.equal(entry.fii.net, 14.33);
  assert.equal(entry.dii.buy, 12905.22);
  assert.equal(parseFiiDii([{ category: 'DII', date: '23-Dec-2026', netValue: '1' }]), null);
  assert.equal(parseFiiDii('junk'), null);
});

test('mergeFiiHistory dedupes by date and sorts', () => {
  const h = mergeFiiHistory(
    [{ date: '2026-12-23', fii: { net: 1 }, dii: { net: 2 } }],
    { date: '2026-12-22', fii: { net: -5 }, dii: { net: 7 } });
  assert.deepEqual(h.map(x => x.date), ['2026-12-22', '2026-12-23']);
  const replaced = mergeFiiHistory(h, { date: '2026-12-23', fii: { net: 14.33 }, dii: { net: 160.5 } });
  assert.equal(replaced.length, 2);
  assert.equal(replaced[1].fii.net, 14.33);
});

test('buildSmartMoney: streaks, recent totals, honest month', () => {
  const mk = (date, f, d) => ({ date, fii: { buy: null, sell: null, net: f }, dii: { buy: null, sell: null, net: d } });
  const sm = buildSmartMoney([
    mk('2026-12-21', -9430, 7655), mk('2026-12-22', -2534, 3331), mk('2026-12-23', 14.33, 160.5),
  ]);
  assert.equal(sm.date, '2026-12-23');
  assert.deepEqual(sm.fiiStreak, { sessions: 1, direction: 'buying' });
  assert.deepEqual(sm.diiStreak, { sessions: 3, direction: 'buying' });
  assert.equal(sm.recent.fiiNet, -11949.67);
  assert.equal(sm.month, null); // history starts mid-month: no fake month total
  const jan = buildSmartMoney([mk('2027-01-04', 100, -50), mk('2027-01-05', 200, 25)]);
  assert.equal(jan.month.fiiNet, 300);
  assert.equal(jan.month.sessions, 2);
  assert.equal(buildSmartMoney([]), null);
});

function zipWithCsv(name, text) {
  const data = deflateRawSync(Buffer.from(text));
  const nameBuf = Buffer.from(name);
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(8, 8);
  local.writeUInt32LE(data.length, 18); local.writeUInt32LE(nameBuf.length, 26);
  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(8, 10);
  central.writeUInt32LE(data.length, 20); central.writeUInt16LE(nameBuf.length, 28);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0); eocd.writeUInt16LE(1, 8); eocd.writeUInt16LE(1, 10);
  eocd.writeUInt32LE(46 + nameBuf.length, 12);
  eocd.writeUInt32LE(30 + nameBuf.length + data.length, 16);
  return Buffer.concat([local, nameBuf, data, central, nameBuf, eocd]);
}

const FO_CSV = [
  'TradDt,FinInstrmTp,TckrSymb,XpryDt,StrkPric,OptnTp,UndrlygPric,OpnIntrst,ChngInOpnIntrst',
  '2026-12-23,IDO,NIFTY,2026-12-29,25400,CE,25526,100,10',
  '2026-12-23,IDO,NIFTY,2026-12-29,25500,CE,25526,300,40',
  '2026-12-23,IDO,NIFTY,2026-12-29,25600,CE,25526,200,-5',
  '2026-12-23,IDO,NIFTY,2026-12-29,25400,PE,25526,400,60',
  '2026-12-23,IDO,NIFTY,2026-12-29,25500,PE,25526,200,20',
  '2026-12-23,IDO,NIFTY,2026-12-29,25600,PE,25526,50,0',
  '2026-12-23,IDO,NIFTY,2027-01-05,25500,CE,25526,99999,1', // later expiry: ignored
  '2026-12-23,STO,RELIANCE,2026-12-29,1500,CE,1500,88888,1', // stock option: ignored
].join('\n');

test('unzipFirstCsv inflates the csv entry', () => {
  assert.equal(unzipFirstCsv(zipWithCsv('BhavCopy.csv', FO_CSV)), FO_CSV);
});

test('buildNiftyOptions: PCR, walls, max pain, nearest expiry only', () => {
  const o = buildNiftyOptions(FO_CSV);
  assert.equal(o.date, '2026-12-23');
  assert.equal(o.expiry, '2026-12-29');
  assert.equal(o.spot, 25526);
  assert.equal(o.atm, 25500);
  assert.equal(o.totalCallOi, 600);
  assert.equal(o.totalPutOi, 650);
  assert.equal(o.pcr, 1.08);
  assert.equal(o.callWall.strike, 25500);
  assert.equal(o.putWall.strike, 25400);
  assert.equal(o.maxPain, 25500);
  assert.equal(o.biggestCallAdd.strike, 25500);
  assert.equal(o.biggestPutAdd.strike, 25400);
  assert.equal(o.strikes.length, 3);
  assert.equal(buildNiftyOptions('a,b\n1,2'), null);
});
