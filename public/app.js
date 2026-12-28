'use strict';
const PERIOD_LABEL = { r1w: '1W', r1m: '1M', r3m: '3M', r6m: '6M' };
const RS_KEY = { r1w: 'rs1w', r1m: 'rs1m', r3m: 'rs3m', r6m: 'rs6m' };
let snapshot = null;
let period = 'leaders';           // 'leaders' | 'r1w' | 'r1m' | 'r3m' | 'r6m'
let sortKey = null, sortDir = -1;
let viewMode = 'all';
const ALLOWED_INDICES = ['Nifty 50','Nifty Next 50','Nifty 100','Nifty 200','Nifty 500','Nifty Bank','Nifty Financial Services','Nifty Midcap 150','Nifty Smallcap 250','Nifty IT','Nifty Metal','Nifty Auto','Nifty PSE','Nifty PSU Bank','Nifty FMCG','Nifty Pharma'];
let selectedIndex = null; // { name, symbols:Set, total } when an index is clicked // 'all' | 'best15' | 'worst15' | 'both15' // null = default ranking for the tab
let shareData = null;
let watchlist = new Set(JSON.parse(localStorage.getItem('karan_marketbreath_watchlist') || '[]'));

const $ = id => document.getElementById(id);
function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  localStorage.setItem('karan_marketbreath_theme', theme);
  const btn = $('themeToggle');
  if (btn) btn.textContent = theme === 'dark' ? '☀️ Light' : '🌙 Dark';
}
applyTheme(localStorage.getItem('karan_marketbreath_theme') || 'dark');
$('themeToggle')?.addEventListener('click', () =>
  applyTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'));
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtPct = v => v === null || v === undefined ? '—' : `${v > 0 ? '+' : ''}${v.toFixed(1)}%`;
const pctCell = v => `<td class="${v === null || v === undefined ? 'muted' : v >= 0 ? 'pos' : 'neg'}">${fmtPct(v)}</td>`;
const activePeriod = () => period === 'leaders' ? 'r3m' : period; // Leaders shows Excess/RS for 3M

function excessOf(stock) {
  const p = activePeriod();
  return stock[p] === null || snapshot.benchmark[p] === null ? null : stock[p] - snapshot.benchmark[p];
}

function filteredStocks() {
  const q = $('search').value.trim().toLowerCase();
  const sector = $('sector').value;
  const minPrice = parseFloat($('minPrice').value) || 0;
  const minTurnover = parseFloat($('minTurnover').value) || 0;
  const within52 = $('within52').value === '' ? null : parseFloat($('within52').value);
  const minAdr = parseFloat($('minAdr').value) || 0;
  let rows = snapshot.stocks.filter(s =>
    (!selectedIndex || selectedIndex.symbols.has(s.symbol)) &&
    (!q || s.symbol.toLowerCase().includes(q) || s.company.toLowerCase().includes(q)) &&
    (!sector || s.industry === sector) &&
    s.close >= minPrice &&
    (minTurnover === 0 || (s.avgTurnoverCr ?? -1) >= minTurnover) &&
    (within52 === null || (s.dist52wHighPct !== null && s.dist52wHighPct >= -within52)) &&
    (minAdr === 0 || (s.adrPct ?? -1) >= minAdr) &&
    (!$('above50').checked || s.above50dma === true) &&
    (!$('watchOnly').checked || watchlist.has(s.symbol))
  );
  const key = sortKey || (period === 'leaders' ? 'composite' : period);
  const value = s => key === 'excess' ? excessOf(s) : key === 'rs' ? s[RS_KEY[activePeriod()]] : s[key];
  rows.sort((a, b) => {
    const va = value(a), vb = value(b);
    if (typeof va === 'string') return sortDir * va.localeCompare(vb);
    return sortDir * ((va ?? -Infinity) - (vb ?? -Infinity));
  });
  return rows;
}

function signals(s) {
  // Simple signals: strength, trend, ADR (Karan trades high ADR stocks).
  const pills = [`<span class="pill sigStrong" title="Beat Nifty 500 in ${s.outperformCount} of 4 periods">${s.outperformCount}/4 strong</span>`];
  if (s.above50dma === true) pills.push('<span class="pill sigUp" title="Price is above its 50-day average: trend is up">▲ Trend up</span>');
  else if (s.above50dma === false) pills.push('<span class="pill sigDown" title="Price is below its 50-day average: trend is weak">▼ Trend weak</span>');
  if (s.adrPct !== null) pills.push(`<span class="pill ${s.adrPct >= 4 ? 'sigAdrHigh' : 'sigAdr'}" title="ADR = average daily range % over 20 days. Higher ADR = bigger daily moves">ADR ${s.adrPct.toFixed(1)}%</span>`);
  if (s.dist52wHighPct !== null && s.dist52wHighPct >= -3)
    pills.push('<span class="pill sigHigh" title="Within 3% of its 52-week high">Near 52w high</span>');
  return pills.join('');
}

function render() {
  const b = snapshot.benchmark;
  const n50 = snapshot.indices.find(i => i.name === 'Nifty 50');
  const heatCls = val => val === null || val === undefined ? '' : val >= 5 ? 'up2' : val >= 0 ? 'up1' : val > -5 ? 'down1' : 'down2';
  const chip = (label, val) => `<span class="retChip ${heatCls(val)}">${label} ${fmtPct(val)}</span>`;
  const sparkline = x => {
    const pts = (x?.spark || []).filter(v => Number.isFinite(v));
    if (pts.length < 2) return '';
    const min = Math.min(...pts), max = Math.max(...pts), span = (max - min) || 1;
    const line = pts.map((v, i) => `${(i / (pts.length - 1) * 160).toFixed(1)},${(24 - (v - min) / span * 20).toFixed(1)}`).join(' ');
    const up = pts.at(-1) >= pts[0];
    return `<svg class="spark" viewBox="0 0 160 26" preserveAspectRatio="none" aria-hidden="true"><polyline points="${line}" fill="none" stroke="${up ? 'var(--good)' : 'var(--bad)'}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/></svg>`;
  };
  const indexCard = (name, x) => `<div class="stat indexStat"><div class="k">${name}</div>
    <div class="v">${x ? x.close.toLocaleString('en-IN') : '—'}</div>
    ${sparkline(x)}
    <div class="chips">${x ? chip('1W', x.r1w) + chip('1M', x.r1m) + chip('3M', x.r3m) + chip('6M', x.r6m) : ''}</div></div>`;
  const qullaCount = snapshot.stocks.filter(x => x.qullamaggie === true).length;
  const hasQulla = snapshot.stocks.some(x => 'qullamaggie' in x);
  // Update29 simple first screen: only the two Nifty cards here.
  $('benchmarkStats').innerHTML = indexCard('Nifty 50', n50) + indexCard('Nifty 500', b);
  const seeAllCount = $('seeAllCount'); if (seeAllCount) seeAllCount.textContent = snapshot.coverage.stocksRanked;

  // Market Mood: advances, % above 50DMA, % beating Nifty 500 in 1M
  const all = snapshot.stocks;
  const adv = all.filter(x => x.dayChangePct > 0).length;
  const above = all.filter(x => x.above50dma === true).length;
  const beat = all.filter(x => x.r1m !== null && b.r1m !== null && x.r1m > b.r1m).length;
  const moodScore = Math.round((adv / all.length + above / all.length + beat / all.length) / 3 * 100);
  const mood = moodScore >= 70 ? ['Strong', '🟢', 'moodStrong'] : moodScore >= 40 ? ['Sideways', '🟡', 'moodSide'] : ['Weak', '🔴', 'moodWeak'];
  $('marketMood').innerHTML = `<div class="moodTop"><div>
      <div class="moodLabel">Market Mood</div>
      <div class="moodMain ${mood[2]}">${moodScore}<small>/100 · ${mood[0]}</small></div>
    </div></div>
    <div class="moodBar"><div class="moodNeedle" style="left:${moodScore}%"></div></div>
    <div class="moodScale"><span>Weak</span><span>Sideways</span><span>Strong</span></div>
    <div class="moodSub">${adv} of ${all.length} stocks closed up · ${Math.round(above / all.length * 100)}% above 50DMA · ${Math.round(beat / all.length * 100)}% beating Nifty 500 (1 month)</div>
    <div class="moodNote">Market condition only, not buy or sell advice.</div>`;

  // Four glance cards: strongest/weakest sector, top stock, watchlist.
  const SECTOR_INDICES = ['Nifty Bank','Nifty Financial Services','Nifty IT','Nifty Metal','Nifty Auto','Nifty PSE','Nifty PSU Bank','Nifty FMCG','Nifty Pharma'];
  const sectorRanked = snapshot.indices.filter(x => SECTOR_INDICES.includes(x.name))
    .sort((a, c) => (c.meanExcess ?? -Infinity) - (a.meanExcess ?? -Infinity));
  const strongSector = sectorRanked[0], weakSector = sectorRanked[sectorRanked.length - 1];
  const topStock = [...all].filter(x => x.composite !== null).sort((a, c) => c.composite - a.composite)[0];
  const watchNames = all.filter(x => x.watchlist === true)
    .sort((a, c) => (a.watchlistRank ?? 99) - (c.watchlistRank ?? 99));
  const sectorName = x => x ? esc(x.name.replace('Nifty ', '')) : '—';
  $('fourCards').innerHTML =
    `<a class="glanceCard" href="#indicesSection"><span class="k">Strongest Sector</span><span class="glanceName">${sectorName(strongSector)}</span><span class="glanceSub pos">6M ${fmtPct(strongSector?.r6m)}</span></a>` +
    `<a class="glanceCard" href="#indicesSection"><span class="k">Weakest Sector</span><span class="glanceName">${sectorName(weakSector)}</span><span class="glanceSub neg">6M ${fmtPct(weakSector?.r6m)}</span></a>` +
    `<a class="glanceCard" href="#top5"><span class="k">Top Stock</span><span class="glanceName">${topStock ? esc(topStock.symbol) : '—'}</span><span class="glanceSub pos">Score ${topStock ? Math.round(topStock.composite) : '—'} · RS 3M ${topStock?.rs3m ?? '—'}</span></a>` +
    `<a class="glanceCard" href="#tightWatchlist"><span class="k">Watchlist</span><span class="glanceName">${watchNames.length} stock${watchNames.length === 1 ? '' : 's'}</span><span class="glanceSub gold">${watchNames.length ? esc(watchNames[0].symbol) : 'No setup today'}</span></a>`;

  // Smart Money (FII/DII) + Nifty Options EOD helpers
  const fmtDate = iso => {
    if (!iso) return '—';
    const [y, m, d] = iso.split('-').map(Number);
    return `${d} ${['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][m - 1]} ${y}`;
  };
  const fmtCr = v => v === null || v === undefined ? '—'
    : `${v > 0 ? '+' : v < 0 ? '−' : ''}₹${Math.abs(Math.round(v)).toLocaleString('en-IN')} cr`;
  const crCls = v => v > 0 ? 'pos' : v < 0 ? 'neg' : 'muted';

  const sm = snapshot.smartMoney;
  if (!sm) {
    $('smartMoney').innerHTML = `<div class="tightHead"><h2>Smart Money <span>FII / DII</span></h2>
      <span class="badge">Starts with the next data update</span></div>
      <p class="note">Daily FII and DII net buying/selling will appear here after the next evening data update.</p>`;
  } else {
    const sideCard = (label, side, streak) => `<div class="smCard">
        <div class="k">${label} Net</div>
        <div class="smBig ${crCls(side.net)}">${fmtCr(side.net)}</div>
        <div class="smNote">${side.buy !== null && side.buy !== undefined
          ? `Bought ₹${Math.round(side.buy).toLocaleString('en-IN')} cr<br>Sold ₹${Math.round(side.sell).toLocaleString('en-IN')} cr<br>`
          : ''}${streak.direction === 'flat' ? 'Almost flat day'
          : `Net ${streak.direction} for ${streak.sessions} session${streak.sessions === 1 ? '' : 's'}`}</div>
      </div>`;
    const totalCard = sm.month
      ? `<div class="smCard"><div class="k">${fmtDate(sm.month.label + '-01').slice(3)} so far · ${sm.month.sessions} sessions</div>
          <div class="smTotals"><span class="${crCls(sm.month.fiiNet)}">FII ${fmtCr(sm.month.fiiNet)}</span><br>
          <span class="${crCls(sm.month.diiNet)}">DII ${fmtCr(sm.month.diiNet)}</span></div>
          <div class="smNote">Month total of daily provisional figures</div></div>`
      : `<div class="smCard"><div class="k">Last ${sm.recent.sessions} sessions total</div>
          <div class="smTotals"><span class="${crCls(sm.recent.fiiNet)}">FII ${fmtCr(sm.recent.fiiNet)}</span><br>
          <span class="${crCls(sm.recent.diiNet)}">DII ${fmtCr(sm.recent.diiNet)}</span></div>
          <div class="smNote">FII net buyers on ${sm.fiiBuyingDays} of last ${sm.history.length} sessions · DII on ${sm.diiBuyingDays}</div></div>`;
    const maxAbs = Math.max(1, ...sm.history.flatMap(h => [Math.abs(h.fiiNet || 0), Math.abs(h.diiNet || 0)]));
    const bar = (v, cls) => {
      const w = Math.min(50, Math.abs(v || 0) / maxAbs * 50);
      return `<div class="smFill ${cls}" style="${v >= 0 ? `left:50%;width:${w}%` : `right:50%;width:${w}%`}"></div>`;
    };
    const rows = sm.history.map(h => `<div class="smRow" title="${fmtDate(h.date)}: FII ${fmtCr(h.fiiNet)}, DII ${fmtCr(h.diiNet)}">
        <span>${fmtDate(h.date).slice(0, 6)}</span>
        <div class="smTrack"><div class="smMid"></div>${bar(h.fiiNet, h.fiiNet >= 0 ? 'smFiiBuy' : 'smFiiSell')}${bar(h.diiNet, 'smDii')}</div>
        <span class="${crCls(h.fiiNet)}">FII ${fmtCr(h.fiiNet).replace('₹', '').replace(' cr', '')}</span>
      </div>`).join('');
    $('smartMoney').innerHTML = `
      <div class="tightHead"><h2>Smart Money <span>FII / DII</span></h2>
        <span class="badge">Cash market · ${fmtDate(sm.date)} · NSE provisional</span></div>
      <div class="smGrid">${sideCard('FII / FPI', sm.fii, sm.fiiStreak)}${sideCard('DII', sm.dii, sm.diiStreak)}${totalCard}</div>
      <div class="smBars"><div class="k">Net flow, last ${sm.history.length} sessions (₹ crore) — upper bar FII, lower bar DII</div>
        ${rows}
        <div class="smLegend"><span><i class="smDot smFiiBuy"></i>FII buying</span><span><i class="smDot smFiiSell"></i>FII selling</span><span><i class="smDot smDii"></i>DII</span></div>
      </div>
      <p class="note">Net = bought − sold. One day means little — read the streak and chart together. Provisional NSE figures; they can be revised, and sometimes publish after the first evening update. Education only, not buy or sell advice.</p>`;
  }

  // Top 5 strong / weak by composite score. Medals only for winners (top 3 strong), never for weak stocks.
  const byScore = [...all].filter(x => x.composite !== null).sort((a, c) => c.composite - a.composite);
  const topRow = (x, i, strong) => `<div class="topRow">
      <span class="medal ${strong && i < 3 ? 'medalGold' : ''}">${i + 1}</span>
      <span class="topName"><span class="topSym">${esc(x.symbol)}</span><span class="topMeta">1M ${fmtPct(x.r1m)} · ADR ${x.adrPct === null ? '—' : x.adrPct.toFixed(1) + '%'}</span></span>
      <span class="scoreBar"><i style="width:${Math.max(0, Math.min(100, x.composite))}%"></i></span>
      <span class="topScore">${Math.round(x.composite)}</span>
    </div>`;
  const topStrong = byScore.slice(0, 5);
  const topWeak = byScore.slice(-5).reverse();
  $('top5').innerHTML =
    `<div class="topCard"><h3><span class="dot dotGood"></span>Top 5 Strong Stocks</h3>${topStrong.map((x, i) => topRow(x, i, true)).join('')}</div>` +
    `<div class="topCard"><h3><span class="dot dotBad"></span>Top 5 Weak Stocks</h3>${topWeak.map((x, i) => topRow(x, i, false)).join('')}</div>`;

  // Tight Watchlist: strict rule-based study list from the snapshot.
  // Ranked by setup quality in the data script, not by past return.
  const tight = all.filter(x => x.watchlist === true)
    .sort((a, c) => (a.watchlistRank ?? 99) - (c.watchlistRank ?? 99));
  const hasWatchlistData = all.some(x => 'watchlist' in x);
  const tightBadges = x => {
    const badges = [];
    if (x.volumeDryRatio !== null && x.volumeDryRatio !== undefined) {
      if (x.volumeDryRatio < 0.8) badges.push('<span class="pill sigUp" title="Recent 5-day volume is well below its 50-day average">Volume Dry</span>');
      else if (x.volumeDryRatio < 1) badges.push('<span class="pill" title="Recent volume is slightly below its 50-day average">Volume almost dry</span>');
      else badges.push('<span class="pill" title="Recent volume is not below its 50-day average">Volume not dry</span>');
    }
    if (x.ema10DistPct !== null && x.ema10DistPct !== undefined) {
      if (x.ema10DistPct >= 0 && x.ema10DistPct <= 3) badges.push('<span class="pill sigUp" title="Price is 0-3% above its 10 EMA: a calm pullback zone">Pullback Zone</span>');
      else if (x.ema10DistPct > 3) badges.push('<span class="pill" title="Price is more than 3% above its 10 EMA">Away from 10 EMA</span>');
    }
    badges.push('<span class="pill sigAdrHigh" title="ADR 4% or more: bigger daily moves, size positions with care">ADR 4%+</span>');
    return badges.join('');
  };
  const tightCard = x => `<div class="tightCard${x.watchlistRank === 1 ? ' tightFirst' : ''}">
      <div class="tightRow">
        <div><div class="tightSym"><span class="tightRank">#${x.watchlistRank}</span>${esc(x.symbol)}</div>
        <div class="company">${esc(x.company)}</div></div>
        <div class="tightClose">₹${x.close.toLocaleString('en-IN')}<small>Close</small></div>
      </div>
      <div class="tightGrid">
        <div><div class="k">6 Month</div><div class="v ${x.r6m >= 0 ? 'pos' : 'neg'}">${fmtPct(x.r6m)}</div></div>
        <div><div class="k">ADR</div><div class="v">${x.adrPct === null ? '—' : x.adrPct.toFixed(1) + '%'}</div></div>
        <div><div class="k">Tight</div><div class="v">${x.tightRatio === null ? '—' : x.tightRatio.toFixed(1) + 'x'}</div></div>
        <div><div class="k">From 10 EMA</div><div class="v">${fmtPct(x.ema10DistPct)}</div></div>
        <div><div class="k">52W High</div><div class="v">${fmtPct(x.dist52wHighPct)}</div></div>
      </div>
      <div>${tightBadges(x)}</div>
    </div>`;
  $('tightWatchlist').innerHTML = `
    <div class="tightHead">
      <h2>Tight <span>Watchlist</span></h2>
      <span class="badge">${hasWatchlistData ? `${tight.length} stock${tight.length === 1 ? '' : 's'} · Data as of ${esc(snapshot.asOf)}` : 'Starts with the next data update'}</span>
    </div>
    <p class="note tightSub">Leader + high ADR + tight base. This is a watchlist, not a buy list.</p>
    <div class="tightRule">
      <div><b>1 · Leader</b>Top 6-month group, near its 52-week high</div>
      <div><b>2 · Strength</b>ADR 4%+ and 10 EMA &gt; 21 EMA &gt; 50 EMA, rising</div>
      <div><b>3 · Tight base</b>15-day range small for its own ADR, volume drying up</div>
    </div>
    ${!hasWatchlistData
      ? '<div class="tightEmpty">The watchlist will appear after the next evening data update.</div>'
      : tight.length
        ? `<div class="tightCards">${tight.map(tightCard).join('')}</div>`
        : '<div class="tightEmpty"><strong>No stock passes every rule today.</strong> The watchlist is empty — that is also a signal. Do not force a trade.</div>'}
    <p class="note">Updates with the evening data. Education only, not buy or sell advice. High ADR stocks move fast in both directions — study the chart, catalyst and risk first.</p>`;

  // Qullamaggie (India-adapted): only stocks passing every rule in the
  // data script appear here. Separate from the Tight Watchlist.
  const qulla = all.filter(x => x.qullamaggie === true)
    .sort((a, c) => (a.qullamaggieRank ?? 99) - (c.qullamaggieRank ?? 99));
  const hasQullaData = all.some(x => 'qullamaggie' in x);
  const qullaBestRs = x => {
    const parts = [['1M', x.rs1m], ['3M', x.rs3m], ['6M', x.rs6m]].filter(([, v]) => v !== null && v !== undefined);
    if (!parts.length) return '—';
    const [label, v] = parts.sort((a, c) => c[1] - a[1])[0];
    return `${label} RS ${v}`;
  };
  const qullaCard = x => `<div class="tightCard${x.qullamaggieRank === 1 ? ' tightFirst' : ''}">
      <div class="tightRow">
        <div><div class="tightSym"><span class="tightRank">#${x.qullamaggieRank}</span>${esc(x.symbol)}</div>
        <div class="company">${esc(x.company)}</div></div>
        <div class="tightClose">₹${x.close.toLocaleString('en-IN')}<small>Close</small></div>
      </div>
      <div class="tightGrid">
        <div><div class="k">Leader</div><div class="v">${qullaBestRs(x)}</div></div>
        <div><div class="k">ADR</div><div class="v">${x.adrPct === null ? '—' : x.adrPct.toFixed(1) + '%'}</div></div>
        <div><div class="k">Tight</div><div class="v">${x.tightRatio === null ? '—' : x.tightRatio.toFixed(1) + 'x'}</div></div>
        <div><div class="k">From 10 EMA</div><div class="v">${fmtPct(x.ema10DistPct)}</div></div>
        <div><div class="k">Turnover</div><div class="v">${x.medianTurnoverCr === null || x.medianTurnoverCr === undefined ? '—' : '₹' + Math.round(x.medianTurnoverCr) + ' cr'}</div></div>
        <div><div class="k">52W High</div><div class="v">${fmtPct(x.dist52wHighPct)}</div></div>
      </div>
      <div><span class="pill sigUp" title="Lowest low of the last 5 sessions is above the 5 sessions before">Higher Lows</span>${x.volumeDryRatio !== null && x.volumeDryRatio !== undefined && x.volumeDryRatio < 0.8 ? '<span class="pill sigUp" title="Recent 5-day volume is well below its 50-day average">Volume Dry</span>' : ''}<span class="pill sigAdrHigh" title="ADR 4% or more: bigger daily moves, size positions with care">ADR 4%+</span></div>
    </div>`;
  $('qullamaggie').innerHTML = `
    <div class="tightHead">
      <h2>Qullamaggie <span>Setups</span></h2>
      <span class="badge">${hasQullaData ? `${qulla.length} stock${qulla.length === 1 ? '' : 's'} · Data as of ${esc(snapshot.asOf)}` : 'Starts with the next data update'}</span>
    </div>
    <p class="note tightSub">Kristjan Kullamägi's breakout method, adapted for India. Only stocks passing every rule appear here. A study list, not a buy list.</p>
    <div class="tightRule">
      <div><b>1 · Leader + fast + liquid</b>RS 90+ in 1M, 3M or 6M · ADR 4%+ · turnover ₹10 cr/day+</div>
      <div><b>2 · Tight base, higher lows</b>Surfing rising 10 &gt; 21 &gt; 50 EMA, near 52-week high, not extended</div>
      <div><b>3 · No chasing</b>Not already up more than 2/3 of its ADR today. No setup = sit out</div>
    </div>
    ${!hasQullaData
      ? '<div class="tightEmpty">The Qullamaggie list will appear after the next evening data update.</div>'
      : qulla.length
        ? `<div class="tightCards">${qulla.map(qullaCard).join('')}</div>`
        : '<div class="tightEmpty"><strong>No stock passes every Qullamaggie rule today.</strong> That is normal — his first lesson is patience. Do not force a trade.</div>'}
    <p class="note">His method loses on most trades and lives on a few big winners. Study the chart, check the results date, and fix your rupee risk before any trade. Education only, not buy or sell advice.</p>`;

  // Nifty Options (end of day): PCR, max pain, OI walls and OI by strike.
  const no = snapshot.niftyOptions;
  if (!no) {
    $('niftyOptions').innerHTML = `<div class="tightHead"><h2>Nifty Options <span>End of Day</span></h2>
      <span class="badge">Starts with the next data update</span></div>
      <p class="note">PCR, max pain and open-interest walls for the nearest Nifty expiry will appear here after the next evening data update.</p>`;
  } else {
    const fmtOi = v => v >= 10000000
      ? `${(v / 10000000).toLocaleString('en-IN', { maximumFractionDigits: 2 })} cr`
      : `${(v / 100000).toLocaleString('en-IN', { maximumFractionDigits: 1 })} lakh`;
    const fmtChng = v => `${v > 0 ? '+' : v < 0 ? '−' : ''}${(Math.abs(v) / 100000).toLocaleString('en-IN', { maximumFractionDigits: 1 })} lakh`;
    const pcrNote = no.pcr >= 1.1 ? 'Put-heavy: more Put OI than Call OI'
      : no.pcr >= 0.8 ? 'Balanced: Put and Call OI are close'
      : 'Call-heavy: more Call OI than Put OI';
    const maxOi = Math.max(1, ...no.strikes.flatMap(s => [s.callOi, s.putOi]));
    const oiRows = no.strikes.map(s => `<div class="noRow" title="Strike ${s.strike.toLocaleString('en-IN')}: Call OI ${fmtOi(s.callOi)} (${fmtChng(s.callChngOi)} today), Put OI ${fmtOi(s.putOi)} (${fmtChng(s.putChngOi)} today)">
        <div class="noCallWrap"><div class="noCall${s.strike === no.callWall.strike ? ' noWall' : ''}" style="width:${s.callOi / maxOi * 100}%"></div></div>
        <div class="noStrike${s.strike === no.atm ? ' noAtm' : ''}">${s.strike.toLocaleString('en-IN')}${s.strike === no.atm ? '<small>ATM</small>' : ''}</div>
        <div class="noPutWrap"><div class="noPut${s.strike === no.putWall.strike ? ' noWall' : ''}" style="width:${s.putOi / maxOi * 100}%"></div></div>
      </div>`).join('');
    $('niftyOptions').innerHTML = `
      <div class="tightHead"><h2>Nifty Options <span>End of Day</span></h2>
        <span class="badge">Expiry ${fmtDate(no.expiry)} · Nifty close ${no.spot.toLocaleString('en-IN')} · ${fmtDate(no.date)}</span></div>
      <div class="smGrid noGrid">
        <div class="smCard"><div class="k">PCR (OI)</div><div class="smBig">${no.pcr.toFixed(2)}</div>
          <div class="smNote">${pcrNote}<br>Put OI ${fmtOi(no.totalPutOi)} · Call OI ${fmtOi(no.totalCallOi)}</div></div>
        <div class="smCard"><div class="k">Max Pain</div><div class="smBig">${no.maxPain.toLocaleString('en-IN')}</div>
          <div class="smNote">Expiry level where option buyers together lose the most. Reference level, not a prediction.</div></div>
        <div class="smCard"><div class="k">Call Wall · Resistance</div><div class="smBig neg">${no.callWall.strike.toLocaleString('en-IN')}</div>
          <div class="smNote">Highest Call OI: ${fmtOi(no.callWall.oi)}<br>Change today: ${fmtChng(no.callWall.chngOi)}</div></div>
        <div class="smCard"><div class="k">Put Wall · Support</div><div class="smBig pos">${no.putWall.strike.toLocaleString('en-IN')}</div>
          <div class="smNote">Highest Put OI: ${fmtOi(no.putWall.oi)}<br>Change today: ${fmtChng(no.putWall.chngOi)}</div></div>
      </div>
      <div class="smBars"><div class="k">Open interest by strike — Call bars left, Put bars right</div>
        ${oiRows}
        <div class="smLegend"><span><i class="smDot noCallDot"></i>Call OI</span><span><i class="smDot noPutDot"></i>Put OI</span><span class="noWallTag">Golden border = biggest wall</span></div>
      </div>
      <p class="note">Biggest OI addition today: Call ${no.biggestCallAdd.strike.toLocaleString('en-IN')} (${fmtChng(no.biggestCallAdd.chngOi)}) · Put ${no.biggestPutAdd.strike.toLocaleString('en-IN')} (${fmtChng(no.biggestPutAdd.chngOi)}).
      End-of-day data from the NSE F&amp;O bhavcopy, not live OI. Walls can break — use as reference levels with your own risk plan, not as buy/sell advice.</p>`;
  }

  // Data for the daily share card (same numbers as shown on the page)
  const idxByStrength = snapshot.indices.filter(x => ALLOWED_INDICES.includes(x.name))
    .sort((a, c) => (c.meanExcess ?? -Infinity) - (a.meanExcess ?? -Infinity));
  shareData = {
    asOf: snapshot.asOf, moodLabel: mood[0], moodEmoji: mood[1], moodScore,
    adv, total: all.length,
    abovePct: Math.round(above / all.length * 100),
    beatPct: Math.round(beat / all.length * 100),
    topStrong, topWeak,
    strongIndex: idxByStrength[0] || null,
    weakIndex: idxByStrength[idxByStrength.length - 1] || null,
    nifty50: n50 || null, nifty500: b,
  };

  // Indices
  // All indices, automatically best performing at the top, worst at the bottom.
  const idx = snapshot.indices.filter(x => ALLOWED_INDICES.includes(x.name)).sort((a, c) =>
    period === 'leaders' ? (c.meanExcess ?? -Infinity) - (a.meanExcess ?? -Infinity)
                         : (c[period] ?? -Infinity) - (a[period] ?? -Infinity));
  $('indicesTitle').textContent = period === 'leaders' ? 'Indices — best to worst (all periods)' : `Indices — best to worst (${PERIOD_LABEL[period]})`;
  const heatVal = x => period === 'leaders' ? x.meanExcess : x[period];
  $('indicesHeat').innerHTML = idx.map(x => {
    const v = heatVal(x);
    const cls = v === null || v === undefined ? 'heatFlat' : v >= 5 ? 'heatUp2' : v >= 0 ? 'heatUp1' : v > -5 ? 'heatDown1' : 'heatDown2';
    return `<button type="button" class="heatTile ${cls}" data-index-tile="${esc(x.name)}" title="Click to see ${esc(x.name)} stocks">
      <span class="heatName">${esc(x.name.replace('Nifty ', ''))}</span>
      <span class="heatVal">${fmtPct(v)}</span></button>`;
  }).join('');
  $('indicesTable').querySelector('tbody').innerHTML = idx.map((x, i) => {
    const hasStocks = Array.isArray(x.constituents) && x.constituents.length > 0;
    const cls = [i < 5 ? 'idxTop' : i >= idx.length - 5 ? 'idxWorst' : '',
      hasStocks ? 'idxClickable' : '', selectedIndex?.name === x.name ? 'idxSelected' : ''].join(' ').trim();
    return `<tr class="${cls}" data-index="${esc(x.name)}" title="${hasStocks ? 'Click to see stocks' : 'Constituent list not available for this index'}">
    <td>${i + 1}</td><td><strong>${esc(x.name)}</strong>${hasStocks ? ` <span class="idxCount">${x.constituents.length} stocks ›</span>` : ''}<div class="company">${esc(x.category)}</div></td>
    <td>${x.close.toLocaleString('en-IN')}</td>${pctCell(x.r1w)}${pctCell(x.r1m)}${pctCell(x.r3m)}${pctCell(x.r6m)}
    ${pctCell(period === 'leaders' ? x.meanExcess : (x[period] === null ? null : x[period] - b[period]))}</tr>`; }).join('') +
    // Nifty F&O is not an index with a price; it is the list of F&O stocks.
    // Pinned as its own clickable row at the bottom of the indices list.
    ((snapshot.fnoStocks?.length) ? `<tr class="idxClickable ${selectedIndex?.name === 'Nifty F&O' ? 'idxSelected' : ''}" data-index="Nifty F&O" title="Click to see F&O stocks">
    <td><span class="pill sigAdrHigh">F&amp;O</span></td><td><strong>Nifty F&amp;O</strong> <span class="idxCount">${snapshot.fnoStocks.length} stocks ›</span><div class="company">Futures &amp; Options stocks</div></td>
    <td>—</td><td>—</td><td>—</td><td>—</td><td>—</td><td>—</td></tr>` : '');

  // Stocks
  const p = activePeriod();
  $('excessHead').textContent = `Excess ${PERIOD_LABEL[p]} vs Nifty 500`;
  $('rsHead').textContent = `RS ${PERIOD_LABEL[p]}`;
  $('stocksTitle').textContent = selectedIndex
    ? `${selectedIndex.name} — constituent stocks`
    : period === 'leaders' ? 'Leaders — strongest across all periods' : `Top outperforming stocks — ${PERIOD_LABEL[period]}`;
  const banner = $('indexFilterBanner');
  if (selectedIndex) {
    const inUniverse = snapshot.stocks.filter(s => selectedIndex.symbols.has(s.symbol)).length;
    $('indexFilterText').textContent = `Showing ${selectedIndex.name} stocks: ${inUniverse} of ${selectedIndex.total} constituents` +
      (inUniverse < selectedIndex.total ? ' (only constituents also in the Nifty 500 universe are shown)' : '');
    banner.classList.remove('hidden');
  } else banner.classList.add('hidden');
  const rows = filteredStocks();
  let shown = rows.map((s, i) => ({ s, rank: i + 1 }));
  if (viewMode === 'best15') shown = shown.slice(0, 15);
  else if (viewMode === 'worst15') shown = shown.slice(-15);
  else if (viewMode === 'both15' && shown.length > 30)
    shown = [...shown.slice(0, 15), { divider: true }, ...shown.slice(-15)];
  const viewLabel = { all: `Showing all ${rows.length} stock(s)`, best15: 'Showing top 15 best stocks', worst15: 'Showing top 15 worst stocks', both15: 'Showing best 15 + worst 15 stocks' }[viewMode];
  $('resultCount').textContent = `${viewLabel}. Excess and RS are for ${PERIOD_LABEL[p]}${period === 'leaders' ? ' on this tab' : ''}.`;
  const filtersActive = selectedIndex || sortKey || $('search').value.trim() || $('sector').value ||
    parseFloat($('minPrice').value) > 0 || parseFloat($('minTurnover').value) > 0 ||
    $('within52').value !== '' || parseFloat($('minAdr').value) > 0 ||
    $('above50').checked || $('watchOnly').checked;
  const showMedals = !filtersActive && viewMode !== 'worst15';
  $('stocksTable').querySelector('tbody').innerHTML = shown.map(item => item.divider
    ? '<tr class="divider"><td colspan="13">··· middle stocks hidden ···</td></tr>'
    : ((s, i) => `<tr>
    <td class="rankCell">${showMedals && i <= 3 ? `<span class="medal medalGold">${i}</span>` : i}</td>
    <td><strong>${esc(s.symbol)}</strong><div class="company">${esc(s.company)} · ${esc(s.industry)}</div></td>
    <td><span class="rsPill ${s[RS_KEY[p]] >= 90 ? 'rsHot' : s[RS_KEY[p]] >= 70 ? 'rsGood' : ''}">${s[RS_KEY[p]] ?? '—'}</span></td>
    ${pctCell(excessOf(s))}<td><strong>${s.composite === null ? '—' : Math.round(s.composite)}</strong></td>
    <td>${s.close.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</td>
    ${pctCell(s.dayChangePct)}${pctCell(s.r1w)}${pctCell(s.r1m)}${pctCell(s.r3m)}${pctCell(s.r6m)}
    <td style="text-align:left;white-space:normal;min-width:230px">${signals(s)}</td>
    <td><button class="star ${watchlist.has(s.symbol) ? 'on' : ''}" data-star="${esc(s.symbol)}" aria-label="Watchlist ${esc(s.symbol)}">★</button></td>
  </tr>`)(item.s, item.rank)).join('') || '<tr><td colspan="13" class="muted">No stocks match these filters.</td></tr>';
  document.querySelectorAll('[data-star]').forEach(btn => btn.addEventListener('click', () => {
    const sym = btn.dataset.star;
    watchlist.has(sym) ? watchlist.delete(sym) : watchlist.add(sym);
    localStorage.setItem('karan_marketbreath_watchlist', JSON.stringify([...watchlist]));
    render();
  }));
}

function exportCsv() {
  const p = activePeriod();
  const head = ['Rank', 'Symbol', 'Company', 'Industry', 'Close', 'DayPct', 'R1W', 'R1M', 'R3M', 'R6M', `Excess_${PERIOD_LABEL[p]}`, `RS_${PERIOD_LABEL[p]}`, 'Score', 'OutperformCount', 'Above50DMA', 'Dist52wHighPct', 'ADRpct', 'AvgTurnoverCrPerDay', 'BurstToday', 'Burst5d'];
  const lines = [head.join(',')].concat(filteredStocks().map((s, i) => [
    i + 1, s.symbol, `"${s.company.replace(/"/g, '""')}"`, `"${s.industry.replace(/"/g, '""')}"`, s.close,
    s.dayChangePct ?? '', s.r1w ?? '', s.r1m ?? '', s.r3m ?? '', s.r6m ?? '',
    excessOf(s)?.toFixed(2) ?? '', s[RS_KEY[p]] ?? '', s.composite?.toFixed(1) ?? '', s.outperformCount,
    s.above50dma ?? '', s.dist52wHighPct ?? '', s.adrPct ?? '', s.avgTurnoverCr ?? '', s.burstToday, s.burst5d,
  ].join(',')));
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/csv' }));
  a.download = `karan_marketbreath_${snapshot.asOf}_${period}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
}

async function init() {
  try {
    const res = await fetch('data/snapshot.json', { cache: 'no-cache' });
    if (!res.ok) throw new Error('snapshot missing');
    snapshot = await res.json();
  } catch {
    snapshot = { status: 'empty' };
  }
  if (!snapshot || snapshot.status !== 'ready') {
    $('updateBadge').textContent = 'Awaiting first update';
    $('emptyState').classList.remove('hidden');
    $('sourceLine').textContent = 'Source: official NSE end-of-day archives (once the first update runs).';
    return;
  }
  $('app').classList.remove('hidden');
  $('updateBadge').textContent = `Data as of ${snapshot.asOf} · updated weekday evenings IST`;
  $('sourceLine').textContent = `Source: ${snapshot.source} Last generated: ${new Date(snapshot.generatedAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST.`;
  const sectors = [...new Set(snapshot.stocks.map(s => s.industry))].sort();
  $('sector').innerHTML = '<option value="">All sectors</option>' + sectors.map(s => `<option>${esc(s)}</option>`).join('');

  $('periodTabs').addEventListener('click', e => {
    const btn = e.target.closest('[data-period]');
    if (!btn) return;
    period = btn.dataset.period; sortKey = null; sortDir = -1;
    document.querySelectorAll('#periodTabs button').forEach(x => x.classList.toggle('active', x === btn));
    render();
  });
  $('indicesTable').querySelector('tbody').addEventListener('click', e => {
    const tr = e.target.closest('tr[data-index]');
    if (!tr) return;
    const name = tr.dataset.index;
    const note = $('indexNote');
    if (selectedIndex?.name === name) { selectedIndex = null; note.classList.add('hidden'); render(); return; }
    if (name === 'Nifty F&O' && snapshot.fnoStocks?.length) {
      note.classList.add('hidden');
      selectedIndex = { name, symbols: new Set(snapshot.fnoStocks), total: snapshot.fnoStocks.length };
      render();
      $('stocksSection').scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }
    const index = snapshot.indices.find(x => x.name === name);
    if (!index?.constituents?.length) {
      note.textContent = `Constituent stock list is not available for ${name} yet.`;
      note.classList.remove('hidden');
      return;
    }
    note.classList.add('hidden');
    selectedIndex = { name, symbols: new Set(index.constituents), total: index.constituents.length };
    render();
    $('stocksSection').scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
  $('clearIndexFilter').addEventListener('click', () => { selectedIndex = null; render(); });
  $('fnoBtn')?.addEventListener('click', () => {
    const list = snapshot.fnoStocks || [];
    if (!list.length) { alert('The F&O list is not in the data yet. Run Update market data once from GitHub Actions.'); return; }
    selectedIndex = selectedIndex?.name === 'Nifty F&O' ? null
      : { name: 'Nifty F&O', symbols: new Set(list), total: list.length };
    render();
    document.getElementById('stocksSection')?.scrollIntoView({ behavior: 'smooth' });
  });
  document.addEventListener('click', e => {
    if (e.target.closest('[data-top-fno]')) $('fnoBtn')?.click();
  });
  $('indicesHeat')?.addEventListener('click', e => {
    const tile = e.target.closest('[data-index-tile]');
    if (!tile) return;
    document.querySelector(`tr[data-index="${tile.dataset.indexTile}"]`)?.click();
  });
  document.querySelectorAll('.filterChip').forEach(chipBtn => chipBtn.addEventListener('click', () => {
    const kind = chipBtn.dataset.chip;
    const on = chipBtn.classList.toggle('active');
    if (kind === 'adr') $('minAdr').value = on ? 3 : '';
    else if (kind === 'above50') $('above50').checked = on;
    else if (kind === 'near52') $('within52').value = on ? 10 : '';
    else if (kind === 'fno') { $('fnoBtn')?.click(); return; }
    render();
  }));
  $('viewTabs').addEventListener('click', e => {
    const btn = e.target.closest('[data-view]');
    if (!btn) return;
    viewMode = btn.dataset.view;
    document.querySelectorAll('#viewTabs button').forEach(x => x.classList.toggle('active', x === btn));
    render();
  });
  ['search', 'sector', 'minPrice', 'minTurnover', 'within52', 'minAdr', 'above50', 'watchOnly']
    .forEach(id => $(id).addEventListener('input', render));
  $('resetFilters').addEventListener('click', () => {
    ['search', 'minPrice', 'minTurnover', 'within52', 'minAdr'].forEach(id => $(id).value = '');
    $('sector').value = '';
    ['above50', 'watchOnly'].forEach(id => $(id).checked = false);
    sortKey = null; sortDir = -1; selectedIndex = null;
    document.querySelectorAll('.filterChip').forEach(c => c.classList.remove('active'));
    render();
  });
  $('exportCsv').addEventListener('click', exportCsv);
  document.querySelectorAll('th[data-sort]').forEach(th => th.addEventListener('click', () => {
    if (sortKey === th.dataset.sort) sortDir *= -1;
    else { sortKey = th.dataset.sort; sortDir = th.dataset.sort === 'symbol' ? 1 : -1; }
    render();
  }));
  render();
}

// Daily share card: one tap makes today's card image for WhatsApp / Instagram / X.
function shareText(d) {
  const top = d.topStrong.map((x, i) => `${i + 1}. ${x.symbol} (Score ${Math.round(x.composite)})`).join('\n');
  const weak = d.topWeak.map((x, i) => `${i + 1}. ${x.symbol} (Score ${Math.round(x.composite)})`).join('\n');
  return `📊 Aaj ka Market Mood: ${d.moodLabel} ${d.moodEmoji} ${d.moodScore}/100\n` +
    `Data: ${d.asOf} · ${d.total} mein se ${d.adv} stocks upar band hue\n` +
    (d.strongIndex ? `💪 Sabse strong index: ${d.strongIndex.name}\n` : '') +
    (d.weakIndex ? `📉 Sabse weak index: ${d.weakIndex.name}\n` : '') +
    `\n🏆 Top 5 Strong Stocks\n${top}\n` +
    `\n📉 Top 5 Weak Stocks\n${weak}\n\n` +
    `Poori list free mein dekho: https://karanwithmarket.vercel.app\n` +
    `Instagram: @karansahu02 · Facebook: facebook.com/karansahu02\n` +
    `Ye seekhne ke liye hai, kharidne-bechne ki salah nahi.`;
}

function drawShareCard(d) {
  const c = document.createElement('canvas');
  c.width = 1080; c.height = 1350;
  const x = c.getContext('2d');
  const gold = '#f5b301', white = '#ffffff', muted = '#9fb0c0', green = '#2ecc71', red = '#ff6b6b';
  x.fillStyle = '#0f1419'; x.fillRect(0, 0, 1080, 1350);
  x.strokeStyle = gold; x.lineWidth = 6; x.strokeRect(28, 28, 1024, 1294);
  x.textAlign = 'center';
  x.fillStyle = gold; x.font = '800 56px system-ui, sans-serif';
  x.fillText('marketwithkaran', 540, 104);
  x.fillStyle = muted; x.font = '400 30px system-ui, sans-serif';
  x.fillText('Read market with Karan · Nifty 500 momentum', 540, 148);
  x.fillStyle = white; x.font = '700 34px system-ui, sans-serif';
  x.fillText(`Data as of ${d.asOf}`, 540, 202);

  x.fillStyle = '#171e26'; x.beginPath(); x.roundRect(90, 230, 900, 200, 28); x.fill();
  x.strokeStyle = '#2a3542'; x.lineWidth = 2; x.stroke();
  x.fillStyle = muted; x.font = '700 32px system-ui, sans-serif';
  x.fillText('AAJ KA MARKET MOOD', 540, 288);
  x.fillStyle = d.moodScore >= 70 ? green : d.moodScore >= 40 ? gold : red;
  x.font = '800 78px system-ui, sans-serif';
  x.fillText(`${d.moodLabel} ${d.moodEmoji} ${d.moodScore}/100`, 540, 372);
  x.fillStyle = muted; x.font = '400 29px system-ui, sans-serif';
  x.fillText(`${d.total} mein se ${d.adv} stocks upar · ${d.abovePct}% trend upar`, 540, 416);

  x.textAlign = 'left'; x.font = '700 36px system-ui, sans-serif';
  if (d.strongIndex) { x.fillStyle = green; x.fillText(`💪 Strong index: ${d.strongIndex.name}`, 90, 492); }
  if (d.weakIndex) { x.fillStyle = red; x.fillText(`📉 Weak index: ${d.weakIndex.name}`, 90, 544); }

  // Gainers (left) and losers (right) side by side. Medals only for winners.
  x.font = '800 38px system-ui, sans-serif';
  x.fillStyle = green; x.fillText('🏆 Top 5 Strong', 90, 624);
  x.fillStyle = red; x.fillText('📉 Top 5 Weak', 565, 624);
  x.strokeStyle = '#2a3542'; x.lineWidth = 2;
  x.beginPath(); x.moveTo(540, 648); x.lineTo(540, 928); x.stroke();
  const medals = ['🥇', '🥈', '🥉', '4.', '5.'];
  x.font = '700 34px system-ui, sans-serif';
  d.topStrong.forEach((s, i) => {
    const y = 690 + i * 56;
    x.fillStyle = white; x.textAlign = 'left';
    x.fillText(`${medals[i]} ${s.symbol}`, 90, y);
    x.fillStyle = muted; x.textAlign = 'right';
    x.fillText(`${Math.round(s.composite)}`, 505, y);
  });
  d.topWeak.forEach((s, i) => {
    const y = 690 + i * 56;
    x.fillStyle = white; x.textAlign = 'left';
    x.fillText(`${i + 1}. ${s.symbol}`, 565, y);
    x.fillStyle = muted; x.textAlign = 'right';
    x.fillText(`${Math.round(s.composite)}`, 990, y);
  });
  x.textAlign = 'center'; x.fillStyle = muted; x.font = '400 25px system-ui, sans-serif';
  x.fillText('Naam ke saamne wala number = Score (zyada = zyada strong)', 540, 958);

  x.fillStyle = white; x.font = '800 36px system-ui, sans-serif';
  x.fillText('Follow me 👉', 540, 1024);
  x.font = '700 34px system-ui, sans-serif';
  x.fillStyle = gold;
  x.fillText('Instagram: @karansahu02', 540, 1078);
  x.fillText('Facebook: facebook.com/karansahu02', 540, 1130);
  x.font = '800 38px system-ui, sans-serif';
  x.fillText('karanwithmarket.vercel.app', 540, 1206);
  x.fillStyle = muted; x.font = '400 27px system-ui, sans-serif';
  x.fillText('Seekhne ke liye hai, kharidne-bechne ki salah nahi.', 540, 1256);
  return c;
}

async function shareDailyCard() {
  const msg = $('shareMsg');
  if (!shareData) { if (msg) msg.textContent = 'Data load ho raha hai, ek minute ruko.'; return; }
  const text = shareText(shareData);
  try {
    const blob = await new Promise(res => drawShareCard(shareData).toBlob(res, 'image/png'));
    const file = new File([blob], `marketwithkaran_${shareData.asOf}.png`, { type: 'image/png' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ files: [file], text, title: 'Aaj ka Market Mood' });
      if (msg) msg.textContent = 'Card share ho gaya ✅';
      return;
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = file.name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    let copied = false;
    try { await navigator.clipboard.writeText(text); copied = true; } catch {}
    if (msg) msg.textContent = copied
      ? 'Card download ho gaya aur text copy ho gaya ✅ Ab WhatsApp/Instagram par photo lagakar text paste kar do.'
      : 'Card download ho gaya ✅ Ab use WhatsApp/Instagram par share kar do.';
  } catch (e) {
    if (e && e.name === 'AbortError') return; // user cancelled the share sheet
    if (msg) msg.textContent = 'Card nahi ban paya. Page refresh karke phir try karo.';
  }
}
$('shareCardBtn')?.addEventListener('click', shareDailyCard);

init();

// Back-to-top button
const topBtn = $('topBtn');
window.addEventListener('scroll', () => topBtn?.classList.toggle('show', window.scrollY > 600), { passive: true });
topBtn?.addEventListener('click', () => window.scrollTo({ top: 0, behavior: 'smooth' }));

// Page scroll buttons (also scroll the table box under the finger/mouse area)
const pageStep = () => Math.round(window.innerHeight * 0.8);
$('scrollUp')?.addEventListener('click', () => window.scrollBy({ top: -pageStep(), behavior: 'smooth' }));
$('scrollDown')?.addEventListener('click', () => window.scrollBy({ top: pageStep(), behavior: 'smooth' }));

// About Me popup (no separate section at the bottom)
const aboutModal = document.getElementById('aboutModal');
const openAbout = e => { e?.preventDefault(); aboutModal.classList.remove('hidden'); };
document.getElementById('aboutBtn')?.addEventListener('click', openAbout);
document.getElementById('aboutNav')?.addEventListener('click', openAbout);
document.getElementById('aboutClose')?.addEventListener('click', () => aboutModal.classList.add('hidden'));
aboutModal?.addEventListener('click', e => { if (e.target === aboutModal) aboutModal.classList.add('hidden'); });

// Waitlist (update31): no backend yet — copy details, open Instagram DM to @karansahu02.
document.getElementById('waitlistForm')?.addEventListener('submit', async e => {
  e.preventDefault();
  const name = document.getElementById('wlName')?.value.trim();
  const contact = document.getElementById('wlContact')?.value.trim();
  const level = document.getElementById('wlLevel')?.value;
  const msg = document.getElementById('waitlistMsg');
  if (!name || !contact) { if (msg) msg.textContent = 'Naam aur mobile/email dono bharo.'; return; }
  const text = `Namaste Karan, main course waitlist join karna chahta hoon.\nNaam: ${name}\nMobile/Email: ${contact}\nExperience: ${level}`;
  let copied = false;
  try { await navigator.clipboard.writeText(text); copied = true; } catch {}
  if (msg) msg.textContent = copied
    ? 'Details copy ho gayi ✅ Instagram DM khul raha hai — wahan paste karke bhej do.'
    : 'Instagram DM khul raha hai — apna naam, mobile/email aur experience likh kar bhej do.';
  window.open('https://ig.me/m/karansahu02', '_blank', 'noopener');
});
