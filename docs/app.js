'use strict';
/* Stock forward paper-test dashboard. PAPER ONLY. Data: state.json (daily, from the box) on the `data` branch,
   optional quotes.json (intraday, from the box), and a best-effort in-browser quote attempt. */
const REPO = 'jbozarth206/stock-paper-dashboard';
const RAW = `https://raw.githubusercontent.com/${REPO}/data/`;
const FONT = 'ui-monospace,"SF Mono",Menlo,Consolas,monospace';
const ET = 'America/New_York';
const $ = id => document.getElementById(id);
const pad = n => String(n).padStart(2, '0');
const money = (n, d = 2) => n == null || isNaN(n) ? '—' : (n < 0 ? '-' : '') + '$' + Math.abs(n).toLocaleString('en-US', {minimumFractionDigits: d, maximumFractionDigits: d});
const smoney = (n, d = 2) => n == null || isNaN(n) ? '—' : (n >= 0 ? '+' : '-') + '$' + Math.abs(n).toLocaleString('en-US', {minimumFractionDigits: d, maximumFractionDigits: d});
const spct = (x, d = 2) => x == null || isNaN(x) ? '—' : (x >= 0 ? '+' : '') + (x * 100).toFixed(d) + '%';
const px2 = n => n == null ? '—' : Number(n).toFixed(2);
const cls = n => n > 0 ? 'up' : n < 0 ? 'down' : 'mut';
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}[c]));
const fmtDate = d => { if (d === 'start') return 'start'; const [y, m, dd] = d.split('-').map(Number); return new Date(Date.UTC(y, m - 1, dd)).toLocaleDateString('en-US', {month: 'short', day: 'numeric', timeZone: 'UTC'}); };
const fmtET = iso => new Date(iso).toLocaleString('en-US', {month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: ET}) + ' ET';
const ago = s => s < 90 ? Math.round(s) + 's' : s < 5400 ? Math.round(s / 60) + ' min' : s < 172800 ? (s / 3600).toFixed(1) + ' h' : Math.round(s / 86400) + ' d';

function etNow() {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', {timeZone: ET, hour12: false, weekday: 'short', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit'}).formatToParts(new Date()).map(x => [x.type, x.value]));
  const h = +p.hour % 24;
  return {date: `${p.year}-${p.month}-${p.day}`, h, m: +p.minute, s: +p.second, wd: p.weekday, mins: h * 60 + +p.minute};
}
const marketHours = () => { const n = etNow(); return !['Sat', 'Sun'].includes(n.wd) && n.mins >= 570 && n.mins < 960; };   // 9:30–16:00 ET (holidays caught by stale quote time)

let S = null, QJ = null, A = null, LIVE = {quotes: {}, src: null, at: 0, fails: 0, pauseUntil: 0, note: ''}, TAB = 'combo', lastLoad = 0;

async function jget(url) {
  const r = await fetch(url + (url.includes('?') ? '&' : '?') + 't=' + Math.floor(Date.now() / 60000), {cache: 'no-store'});
  if (!r.ok) throw new Error(r.status); return r.json();
}
async function loadState() {
  try { try { S = await jget(RAW + 'state.json'); } catch (e0) { await new Promise(r => setTimeout(r, 1500)); S = await jget(RAW + 'state.json'); } }
  catch (e) { try { S = await jget('data/state.json'); } catch (e2) { if (!S) S = {status: 'error'}; } }
  try { A = await jget(RAW + 'active.json'); } catch (e) { if (S && S.active) A = S.active; }
  lastLoad = Date.now(); render();
}

/* ---------------- live quotes ----------------
   1) quotes.json published by the box (server-side, keyless Yahoo) when fresh;
   2) best-effort browser fetch of Yahoo's chart API through a public CORS relay (Yahoo itself sends no CORS headers, relays are flaky);
   3) otherwise: daily close only, and the page says so. */
const symbols = () => S && S.marks ? Object.keys(S.marks) : ['SPY'];
async function loadQuotes() {
  if (!S || S.status !== 'live') { LIVE.note = ''; return; }
  const now = Date.now() / 1000;
  if (!marketHours()) { LIVE.src = null; LIVE.quotes = {}; LIVE.note = 'market closed'; render(); return; }
  try {   // 1) box-published quotes
    const q = await jget(RAW + 'quotes.json'); QJ = q;
    const age = now - Date.parse(q.generated_at_utc) / 1000;
    const stale = Object.values(q.quotes || {}).every(v => !v.t || now - v.t > 1200);
    if (age < 1200 && !stale && q.last_bar === S.last_bar) { LIVE = {quotes: q.quotes, src: 'box feed', at: Date.parse(q.generated_at_utc) / 1000, fails: 0, pauseUntil: 0, note: ''}; render(); return; }
  } catch (e) {}
  if (now < LIVE.pauseUntil) { LIVE.src = null; render(); return; }
  const out = {};   // 2) relay attempt
  await Promise.all(symbols().map(async s => {
    try {
      const u = 'https://api.allorigins.win/raw?url=' + encodeURIComponent(`https://query1.finance.yahoo.com/v8/finance/chart/${s}?range=1d&interval=1d`);
      const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 7000);
      const r = await fetch(u, {signal: ctl.signal, cache: 'no-store'}); clearTimeout(t);
      const m = (await r.json()).chart.result[0].meta;
      if (m.regularMarketPrice) out[s] = {price: m.regularMarketPrice, prev_close: m.chartPreviousClose, t: m.regularMarketTime};
    } catch (e) {}
  }));
  const need = symbols().length, got = Object.keys(out).length;
  if (got === need && Object.values(out).some(v => now - v.t < 1200)) { LIVE = {quotes: out, src: 'relay', at: now, fails: 0, pauseUntil: 0, note: ''}; }
  else { LIVE.fails++; LIVE.quotes = {}; LIVE.src = null; LIVE.note = 'live feed unavailable'; if (LIVE.fails >= 3) LIVE.pauseUntil = now + 600; }
  render();
}

/* ---------------- calculations ---------------- */
const isLive = () => LIVE.src && Object.keys(LIVE.quotes).length && symbols().every(s => LIVE.quotes[s]);
function liveMark(sym) {   // dividend-adjusted basis, scaled from the last published close
  const m = S.marks && S.marks[sym], q = LIVE.quotes[sym];
  return m && q ? m.adj * q.price / m.raw : null;
}
function stratView(name) {
  const st = S.strategies[name]; if (!st) return null;
  const cash0 = S.cash, last = st.equity[st.equity.length - 1][1];
  let eq = last, liveEq = null;
  if (isLive()) {
    let d = 0; for (const p of st.positions) { const lm = liveMark(p.symbol); if (lm != null) d += p.shares * (lm - p.last_adj); }
    liveEq = last + d; eq = liveEq;
  }
  const pos = st.positions.map(p => { const lm = isLive() ? liveMark(p.symbol) : null; const mk = lm ?? p.last_adj;
    return {...p, strat: name, mark: mk, pnl: p.shares * (mk - p.entry_px), pnlPct: mk / p.entry_px - 1, value: p.shares * mk}; });
  return {name, st, series: st.equity.map(([d, v]) => ({d, v})), last, eq, liveEq, pos, cash0};
}
function combine(a, b) {
  const mb = new Map(b.series.map(x => [x.d, x.v])), series = a.series.filter(x => mb.has(x.d)).map(x => ({d: x.d, v: (x.v + mb.get(x.d)) / 2}));
  return {name: 'combo', st: null, series, last: (a.last + b.last) / 2, eq: (a.eq + b.eq) / 2, liveEq: a.liveEq != null ? (a.liveEq + b.liveEq) / 2 : null, pos: [...a.pos, ...b.pos], cash0: a.cash0, cash: (a.st.cash + b.st.cash) / 2};
}
function maxDD(vals) { let pk = -1e18, dd = 0; for (const v of vals) { pk = Math.max(pk, v); dd = Math.min(dd, v / pk - 1); } return dd; }
function spySeries() {
  const s = (S.spy || []).map(([d, v]) => ({d, v}));
  let liveV = null; if (isLive() && s.length && S.marks.SPY) liveV = s[s.length - 1].v * LIVE.quotes.SPY.price / S.marks.SPY.raw;
  return {s, liveV};
}

/* ---------------- rendering ---------------- */
function render() {
  if (!S) return;
  const alertEl = $('alert');
  if (S.status === 'error') { $('hero-body').innerHTML = `<div class="empty"><div class="big">Can't load data</div>Check your connection and pull to refresh.</div>`; return; }
  const live = isLive();
  // header freshness
  const pub = S.generated_at_et ? fmtET(S.generated_at_et) : '—';
  $('fresh').innerHTML = `published ${pub}`;
  $('livepill').innerHTML = S.status !== 'live' ? '' : live ? `<span class="pill live"><span class="dot"></span>LIVE · ${LIVE.src}</span>`
    : marketHours() ? `<span class="pill warn2">DAILY DATA · ${esc(LIVE.note || 'checking live feed…')}</span>` : `<span class="pill daily">MARKET CLOSED · last close</span>`;
  // staleness alert
  alertEl.innerHTML = ''; alertEl.className = '';
  if (S.status === 'live') {
    const n = etNow(), wk = !['Sat', 'Sun'].includes(n.wd);
    let exp = new Date(Date.parse(n.date + 'T12:00:00Z')); if (wk && n.mins < 975) exp = new Date(+exp - 864e5);
    while ([0, 6].includes(exp.getUTCDay())) exp = new Date(+exp - 864e5);
    let bd = 0; for (let t = Date.parse(S.last_bar + 'T12:00:00Z') + 864e5; t <= +exp; t += 864e5) { const wd = new Date(t).getUTCDay(); if (wd && wd < 6) bd++; }
    if (bd === 1 && wk && n.mins >= 975 && n.mins < 1140) { alertEl.className = 'banner'; alertEl.innerHTML = `<b>WAITING FOR TONIGHT'S UPDATE.</b> Last data is the ${fmtDate(S.last_bar)} close; today's signals publish after the close (usually by ~5:30 PM ET).`; }
    else if (bd >= 1) { alertEl.className = 'banner warn'; alertEl.innerHTML = `<b>DATA MAY BE STALE.</b> Last published close is ${fmtDate(S.last_bar)}. If this persists past a market holiday, the daily publish job isn't running.`; }
  }
  document.querySelectorAll('.tab').forEach(b => b.classList.toggle('on', b.dataset.t === TAB));
  $('hero-title').textContent = TAB === 'combo' ? '50/50 COMBINED · FORWARD TEST' : S.strategies && S.strategies[TAB] ? S.strategies[TAB].label.toUpperCase() + ' · FORWARD TEST' : 'FORWARD TEST';
  if (TAB === 'active') { alertEl.innerHTML = ''; alertEl.className = ''; return renderActive(); }
  setCardTitles(false);
  renderBacktest();
  if (S.status !== 'live' || !S.strategies.dualmom || !S.strategies.donchian) return renderEmpty();
  const dm = stratView('dualmom'), dc = stratView('donchian');
  const V = TAB === 'combo' ? combine(dm, dc) : TAB === 'dualmom' ? dm : dc;
  const spy = spySeries();
  renderHero(V, spy, dm, dc); renderChart(V, spy); renderPositions(V); renderPending(); renderTrades();
}
function renderEmpty() {
  $('hero-body').innerHTML = `<div class="empty"><div class="big">No forward data yet</div>${esc(S.message || 'First signals tonight after the close.')}<br><span class="mut">The test starts with the first close it logs${S.forward_start ? ' (' + fmtDate(S.forward_start) + ')' : ''}. This page fills in automatically once the first day is published.</span></div>`;
  $('chart-body').innerHTML = `<div class="empty mut">The equity curve vs SPY starts after the first logged close.</div>`;
  $('pos-body').innerHTML = `<div class="empty mut">No hypothetical positions yet.</div>`;
  $('pend-body').innerHTML = `<div class="empty mut">Nothing pending. First signals are recorded tonight after the close.</div>`;
  $('trade-body').innerHTML = `<div class="empty mut">No trades or signals logged yet.</div>`;
  $('chart-sub').textContent = ''; $('pos-sub').textContent = ''; $('trade-sub').textContent = '';
}
function renderHero(V, spy, dm, dc) {
  const eq = V.eq, ret = eq / V.cash0 - 1;
  const dates = V.series.map(x => x.d), vals = V.series.map(x => x.v); if (V.liveEq != null) vals.push(V.liveEq);
  const dd = maxDD(vals);
  let today, todayLbl;
  if (V.liveEq != null) { today = V.liveEq - V.last; todayLbl = 'TODAY (LIVE)'; }
  else { const n = V.series.length; today = n > 1 ? V.last - V.series[n - 2].v : 0; todayLbl = n > 1 ? `LAST SESSION (${fmtDate(V.series[n - 1].d)})` : 'LAST SESSION'; }
  const sBase = S.cash, spyEnd = spy.liveV ?? (spy.s.length ? spy.s[spy.s.length - 1].v : null), spyRet = spyEnd != null ? spyEnd / sBase - 1 : null;
  const vs = spyRet != null ? ret - spyRet : null;
  const cash = V.cash ?? V.st.cash, invested = V.pos.reduce((a, p) => a + p.value, 0);
  const closed = TAB === 'combo' ? dm.st.n_closed + dc.st.n_closed : V.st.n_closed, wins = TAB === 'combo' ? dm.st.wins + dc.st.wins : V.st.wins;
  const days = V.series.length - 1;
  $('hero-body').innerHTML = `
  <div class="hero-main"><div><div class="lbl">PAPER EQUITY${V.liveEq != null ? ' (LIVE)' : ' (AT CLOSE ' + fmtDate(V.series[V.series.length - 1].d).toUpperCase() + ')'}</div>
    <div class="bignum">${money(eq)}</div><div class="sub">started ${money(V.cash0, 0)} · ${days} trading day${days === 1 ? '' : 's'} since ${fmtDate(S.forward_start || dates[0])}</div></div>
    <div class="hero-stats"><div><div class="lbl">TOTAL RETURN</div><div class="num ${cls(ret)}">${spct(ret)}</div></div>
    <div><div class="lbl">SPY</div><div class="num ${cls(spyRet)}">${spct(spyRet)}</div></div></div></div>
  <div class="statgrid">
    <div class="stat"><div class="lbl">${todayLbl}</div><div class="v ${cls(today)}">${smoney(today)}</div></div>
    <div class="stat"><div class="lbl">VS SPY</div><div class="v ${cls(vs)}">${vs == null ? '—' : (vs >= 0 ? '+' : '') + (vs * 100).toFixed(2) + ' pts'}</div></div>
    <div class="stat"><div class="lbl">MAX DRAWDOWN</div><div class="v ${dd < -0.0005 ? 'down' : 'mut'}">${(dd * 100).toFixed(2)}%</div></div>
    <div class="stat"><div class="lbl">INVESTED / CASH</div><div class="v">${(invested / (TAB === 'combo' ? 2 : 1) / eq * 100).toFixed(0)}% <span class="mut" style="font-size:12px">/ ${money(cash, 0)}</span></div></div>
    <div class="stat"><div class="lbl">CLOSED TRADES</div><div class="v">${closed}${closed ? ` <span class="mut" style="font-size:12px">· ${wins} won</span>` : ''}</div></div>
    <div class="stat"><div class="lbl">REALIZED P&amp;L</div><div class="v ${cls(TAB === 'combo' ? dm.st.realized + dc.st.realized : V.st.realized)}">${smoney(TAB === 'combo' ? (dm.st.realized + dc.st.realized) / 2 : V.st.realized, 0)}</div></div>
  </div>
  ${days < 20 ? `<div class="note">Only ${days} day${days === 1 ? '' : 's'} of forward data: returns this short are mostly noise. Judge over months.</div>` : ''}`;
}
function renderChart(V, spy) {
  const s = V.series.map(x => ({d: x.d, v: x.v}));
  if (V.liveEq != null) s.push({d: 'live', v: V.liveEq});
  $('chart-sub').textContent = `since ${fmtDate(S.forward_start || s[0].d)}`;
  $('chart-body').innerHTML = `<div class="chartbox"><canvas id="cv"></canvas></div>
    <div class="legend"><span><i style="background:var(--teal)"></i>${TAB === 'combo' ? '50/50' : esc(S.strategies[TAB].short)}</span><span><i style="background:var(--amber)"></i>SPY (buy &amp; hold)</span><span class="dim">dashed = $100k start</span></div>
    <div class="readout" id="readout">${s.length < 2 ? 'Only one data point so far — the line appears after the next close.' : 'Touch the chart to see values.'}</div>`;
  const sp = spy.s.map(x => ({d: x.d, v: x.v})); if (spy.liveV != null) sp.push({d: 'live', v: spy.liveV});
  drawChart($('cv'), s, sp, V.cash0);
}
function drawChart(cv, a, b, base) {
  const dpr = Math.min(3, window.devicePixelRatio || 1), w = cv.clientWidth, h = cv.clientHeight;
  cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
  const c = cv.getContext('2d'); c.setTransform(dpr, 0, 0, dpr, 0, 0);
  const dates = [...new Set([...a, ...b].map(x => x.d))].sort((x, y) => x === 'live' ? 1 : y === 'live' ? -1 : x < y ? -1 : 1);
  const all = [...a, ...b].map(x => x.v).concat([base]);
  let lo = Math.min(...all), hi = Math.max(...all); const padv = Math.max((hi - lo) * .12, base * .002); lo -= padv; hi += padv;
  const L = 52, R = 8, T = 8, B = 20, X = i => dates.length < 2 ? L + (w - L - R) / 2 : L + (w - L - R) * i / (dates.length - 1), Y = v => T + (h - T - B) * (1 - (v - lo) / (hi - lo));
  c.font = `600 10px ${FONT}`; c.textBaseline = 'middle';
  for (let i = 0; i <= 4; i++) { const v = lo + (hi - lo) * i / 4, y = Y(v); c.strokeStyle = 'rgba(255,255,255,.06)'; c.beginPath(); c.moveTo(L, y); c.lineTo(w - R, y); c.stroke(); c.fillStyle = '#7b8794'; c.textAlign = 'right'; c.fillText('$' + Math.round(v).toLocaleString('en-US'), L - 5, y); }
  c.setLineDash([4, 4]); c.strokeStyle = 'rgba(255,255,255,.35)'; c.beginPath(); c.moveTo(L, Y(base)); c.lineTo(w - R, Y(base)); c.stroke(); c.setLineDash([]);
  const line = (ser, col, wd) => { c.strokeStyle = col; c.lineWidth = wd; c.lineJoin = 'round'; c.beginPath(); ser.forEach((p, k) => { const x = X(dates.indexOf(p.d)), y = Y(p.v); k ? c.lineTo(x, y) : c.moveTo(x, y); }); c.stroke();
    const p = ser[ser.length - 1]; c.fillStyle = col; c.beginPath(); c.arc(X(dates.indexOf(p.d)), Y(p.v), 3.2, 0, 7); c.fill(); };
  line(b, '#ffb224', 1.8); line(a, '#3ee6c9', 2.4);
  c.fillStyle = '#7b8794'; c.textBaseline = 'alphabetic'; c.textAlign = 'left'; c.fillText(fmtDate(dates[0]), L, h - 5);
  c.textAlign = 'right'; const lastD = dates[dates.length - 1]; c.fillText(lastD === 'live' ? 'live' : fmtDate(lastD), w - R, h - 5);
  cv.onpointermove = cv.onpointerdown = ev => {
    const r = cv.getBoundingClientRect(), i = Math.max(0, Math.min(dates.length - 1, Math.round(((ev.clientX - r.left) - L) / ((w - L - R) / Math.max(1, dates.length - 1)))));
    const d = dates[i], va = a.find(x => x.d === d), vb = b.find(x => x.d === d);
    $('readout').innerHTML = `<b>${d === 'live' ? 'live now' : fmtDate(d)}</b> · strategy ${va ? money(va.v, 0) + ' (' + spct(va.v / base - 1) + ')' : '—'} · SPY ${vb ? money(vb.v, 0) + ' (' + spct(vb.v / base - 1) + ')' : '—'}`;
  };
}
function renderPositions(V) {
  const pos = [...V.pos].sort((x, y) => y.value - x.value);
  $('pos-sub').textContent = V.liveEq != null ? 'marked live' : 'marked at last close';
  if (!pos.length) { $('pos-body').innerHTML = `<div class="empty mut">All cash right now — no open hypothetical positions.</div>`; return; }
  const tot = pos.reduce((a, p) => a + p.pnl, 0), mix = TAB === 'combo';
  $('pos-body').innerHTML = `<div class="tblwrap"><table class="tbl"><tr><th>SYMBOL</th><th>SHARES</th><th>ENTRY</th><th>LAST</th><th>P&amp;L</th></tr>
  ${pos.map(p => `<tr><td><b>${p.symbol}</b>${mix ? `<span class="tag ${p.strat === 'dualmom' ? 'dm' : 'dc'}">${p.strat === 'dualmom' ? 'DM' : 'DC'}</span>` : ''}<small>since ${fmtDate(p.entry_date)}${p.stop ? ' · stop ' + px2(p.stop) : ''}</small></td>
    <td>${p.shares.toFixed(1)}</td><td>${px2(p.entry_px)}</td><td>${px2(p.mark)}</td><td class="${cls(p.pnl)}">${smoney(p.pnl, 0)}<small class="${cls(p.pnl)}">${spct(p.pnlPct, 1)}</small></td></tr>`).join('')}
  <tr><td colspan="4" class="mut" style="text-align:right">unrealized total${mix ? ' (both books)' : ''}</td><td class="${cls(tot)}"><b>${smoney(tot, 0)}</b></td></tr></table></div>
  <div class="note">Entry = hypothetical fill at the open ±10 bps slippage. ${V.liveEq != null ? 'Last = live quote.' : 'Last = most recent close.'}</div>`;
}
function renderPending() {
  const p = (S.pending || []).filter(x => TAB === 'combo' || x.strategy === TAB);
  $('pend-body').innerHTML = p.length ? `<div class="list">${p.map(x => `<div class="li"><div><b>${x.side} ${x.symbol}</b><span class="tag ${x.strategy === 'dualmom' ? 'dm' : 'dc'}">${x.strategy === 'dualmom' ? 'DM' : 'DC'}</span>${x.late ? '<span class="tag late">LATE</span>' : ''}<div class="sub">${esc(x.note)} · signal ${fmtDate(x.signal_date)}</div></div><div class="r mut">close ${px2(x.signal_px)}</div></div>`).join('')}</div>`
    : `<div class="empty mut">No orders pending for the next open.</div>`;
}
function renderTrades() {
  const keep = x => TAB === 'combo' || x.strategy === TAB;
  const closed = [];
  for (const n of ['dualmom', 'donchian']) for (const c of (S.strategies[n]?.closed || [])) if (TAB === 'combo' || TAB === n) closed.push({...c, strategy: n});
  closed.sort((a, b) => a.exit_date < b.exit_date ? 1 : -1);
  const ev = (S.recent || []).filter(keep).slice(0, 14);
  const tg = s => `<span class="tag ${s === 'dualmom' ? 'dm' : 'dc'}">${s === 'dualmom' ? 'DM' : 'DC'}</span>`;
  $('trade-sub').textContent = `${closed.length} closed shown`;
  $('trade-body').innerHTML = (closed.length ? `<div class="lbl" style="padding:10px 13px 0">CLOSED TRADES</div><div class="list">${closed.slice(0, 8).map(c => `<div class="li"><div><b>${c.symbol}</b>${tg(c.strategy)}<div class="sub">${fmtDate(c.entry_date)} → ${fmtDate(c.exit_date)} · ${esc(c.reason)}</div></div><div class="r"><span class="${cls(c.pnl)}"><b>${smoney(c.pnl, 0)}</b></span><div class="sub">${px2(c.entry_px)} → ${px2(c.exit_px)} (${spct(c.pnl_pct, 1)})</div></div></div>`).join('')}</div>` : '')
    + `<div class="lbl" style="padding:10px 13px 0">RECENT ACTIVITY</div>` + (ev.length ? `<div class="list">${ev.map(e => { const buy = e.event.includes('ENTRY') || e.event === 'FILL_BUY', sig = e.event.startsWith('SIGNAL');
      return `<div class="li"><div><b>${e.symbol}</b>${tg(e.strategy)}<span class="tag ${buy ? 'buy' : 'sell'}">${sig ? 'SIGNAL ' : 'FILL '}${buy ? 'BUY' : 'SELL'}</span>${e.late ? '<span class="tag late">LATE</span>' : ''}<div class="sub">${esc(e.note)}</div></div><div class="r">${px2(e.price)}${e.shares ? `<div class="sub">${e.shares.toFixed(1)} sh</div>` : ''}<div class="sub">${fmtDate(e.date)}</div></div></div>`; }).join('')}</div>` : `<div class="empty mut">No signals or fills logged yet.</div>`)
    + (S.late_rows ? `<div class="note"><span class="tag late">LATE</span> rows were logged after the next open, so they are not valid forward evidence (${S.late_rows} in the log).</div>` : '');
}
function renderBacktest() {
  const b = S.backtest; if (!b) { $('bt-body').innerHTML = `<div class="empty mut">Backtest reference unavailable.</div>`; return; }
  const hi = n => /SPY buy/.test(n) ? 'amber' : /Dual|Donchian/.test(n) ? 'teal' : 'dim';
  $('bt-body').innerHTML = `<div class="note" style="padding-top:10px">${esc(b.title)}. Out-of-sample = data the tuning never touched. The forward test above uses 10 bps slippage, so expect slightly worse than these.</div>
  <div class="tblwrap"><table class="tbl"><tr><th>STRATEGY</th><th>CAGR</th><th>MAX DD</th><th>SHARPE</th><th>WIN</th></tr>
  ${b.rows.map(r => `<tr class="${hi(r.name)}"><td class="${hi(r.name)}" style="white-space:normal;max-width:150px">${esc(r.name.replace(/^\([a-z]\) /, ''))}</td><td>${esc(r.cagr)}</td><td>${esc(r.maxdd)}</td><td>${esc(r.sharpe)}</td><td>${esc(r.win)}</td></tr>`).join('')}</table></div>
  <div class="note"><b style="color:#cbd5de">Plain read:</b> nothing here beat simply holding SPY on return. Dual momentum matched it with a shallower worst drop (-24% vs -34%), but that edge isn't statistically distinguishable from luck and one setting change cut it to 6%. Donchian earned less (6%) but fell far less and moves differently from the market. The case for these is smoother drawdowns, not higher profit. RSI(2) and pullback were rejected. ${b.ten_bps ? '<br>' + esc(b.ten_bps) : ''}</div>`;
}

/* ---------------- Active (3+/day) intraday paper strategy ---------------- */
const SETUP_LBL = {orb_breakout: 'ORB breakout', vwap_reclaim: 'VWAP reclaim', rsi_dip: 'RSI dip', momentum_pop: 'Momentum pop', ranked_quota: 'Quota fill'};
const setupTag = s => `<span class="tag ${s === 'ranked_quota' ? 'q' : 'ac'}">${esc(SETUP_LBL[s] || s || '')}</span>`;
const fmtT = iso => iso ? new Date(iso).toLocaleTimeString('en-US', {hour: 'numeric', minute: '2-digit', timeZone: ET}) : '—';
const fmtDT = iso => iso ? new Date(iso).toLocaleString('en-US', {month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: ET}) : '—';
function setCardTitles(active) {
  const set = (id, txt) => { const el = document.querySelector(`#${id} .ch span`); if (el) el.textContent = txt; };
  set('chartcard', active ? 'ACTIVE EQUITY VS SPY' : 'EQUITY VS SPY');
  set('poscard', active ? 'OPEN PAPER POSITIONS' : 'HYPOTHETICAL POSITIONS');
  set('pendcard', active ? 'LEARNING BY SETUP TYPE' : 'PENDING ORDERS');
  set('tradecard', active ? 'CLOSED PAPER TRADES' : 'TRADES & SIGNALS');
  set('btcard', active ? 'RULES & BACKTEST CHECK' : 'BACKTEST REFERENCE');
  const pr = document.querySelector('#pendcard .ch .right'); if (pr) pr.textContent = active ? 'forward log' : 'fill at next open';
  const br = document.querySelector('#btcard .ch .right'); if (br) br.textContent = active ? 'paper only' : 'out-of-sample, not forward';
}
function renderActive() {
  setCardTitles(true);
  $('hero-title').textContent = 'ACTIVE (3+/DAY) · INTRADAY PAPER TEST';
  const a = A;
  const n = etNow();
  if (!a) {
    $('livepill').innerHTML = '';
    $('hero-body').innerHTML = `<div class="empty"><div class="big">Active paper trader ready</div>First trades at Monday's 9:30 AM ET open.<br><span class="mut">Waiting for the first publish of the active paper log.</span></div>`;
    for (const id of ['chart-body', 'pos-body', 'pend-body', 'trade-body', 'bt-body']) $(id).innerHTML = `<div class="empty mut">No active-strategy data published yet.</div>`;
    return;
  }
  const ageMin = (Date.now() - Date.parse(a.generated_at_utc)) / 60000;
  $('livepill').innerHTML = marketHours() ? (ageMin < 15 ? `<span class="pill live"><span class="dot"></span>UPDATED ${Math.round(ageMin)} MIN AGO</span>` : `<span class="pill warn2">LAST UPDATE ${esc(fmtDT(a.generated_at_et))}</span>`)
    : `<span class="pill daily">MARKET CLOSED</span>`;
  const ready = a.status !== 'live';
  const eq = a.equity, ret = a.total_return, spyRet = a.spy_return;
  const st = a.stats || {};
  const cnt = a.entries_today || 0, tgt = a.quota_target || 3;
  const todayWord = a.session === n.date ? 'TODAY' : (a.session ? `SESSION ${fmtDate(a.session).toUpperCase()}` : 'TODAY');
  $('hero-body').innerHTML = `
  ${ready ? `<div class="empty"><div class="big">Active paper trader ready — first trades at Monday's 9:30 AM ET open</div><span class="mut">$100,000 hypothetical · long-only · 10 bps slippage per side · flat by 3:50 PM ET daily.</span></div>` : ''}
  <div class="hero-main"><div><div class="lbl">PAPER EQUITY</div>
    <div class="bignum">${money(eq)}</div><div class="sub">started ${money(a.cash_start, 0)} · forward start ${fmtDate(a.forward_start)}${a.last_bar_et ? ' · last 5m bar ' + fmtDT(a.last_bar_et) : ''}</div></div>
    <div class="hero-stats"><div><div class="lbl">TOTAL RETURN</div><div class="num ${cls(ret)}">${spct(ret)}</div></div>
    <div><div class="lbl">SPY</div><div class="num ${cls(spyRet)}">${spct(spyRet)}</div></div></div></div>
  <div style="padding:4px 0 2px"><div class="lbl" style="padding:0 14px">${todayWord}'S ENTRIES VS 3/DAY TARGET</div>
    <div class="prog"><i style="width:${Math.min(100, cnt / tgt * 100)}%"></i></div>
    <div class="sub" style="padding:2px 14px 0"><b style="color:var(--text)">${cnt} / ${tgt}${todayWord === 'TODAY' ? ' today' : ''}</b> · ${a.pure_today || 0} pure-signal · ${a.quota_today || 0} quota-fill${a.halted_today ? ' · <span class="down">daily loss limit hit: new entries halted</span>' : ''}</div></div>
  <div class="statgrid">
    <div class="stat"><div class="lbl">${todayWord}'S P&amp;L</div><div class="v ${cls(a.today_pnl)}">${a.session ? smoney(a.today_pnl) : '—'}</div></div>
    <div class="stat"><div class="lbl">MAX DRAWDOWN</div><div class="v ${a.max_drawdown < -0.0005 ? 'down' : 'mut'}">${((a.max_drawdown || 0) * 100).toFixed(2)}%</div></div>
    <div class="stat"><div class="lbl">WIN RATE</div><div class="v">${st.win_rate == null ? '—' : (st.win_rate * 100).toFixed(0) + '%'} <span class="mut" style="font-size:12px">${st.n ? `· ${st.wins}/${st.n}` : ''}</span></div></div>
    <div class="stat"><div class="lbl">PROFIT FACTOR</div><div class="v">${st.profit_factor == null ? '—' : st.profit_factor.toFixed(2)}</div></div>
    <div class="stat"><div class="lbl">AVG WIN / AVG LOSS</div><div class="v" style="font-size:15px"><span class="up">${st.avg_win == null ? '—' : smoney(st.avg_win, 0)}</span> / <span class="down">${st.avg_loss == null ? '—' : smoney(st.avg_loss, 0)}</span></div></div>
    <div class="stat"><div class="lbl">CASH</div><div class="v">${money(a.cash, 0)}</div></div>
  </div>
  ${(a.daily || []).length < 20 ? `<div class="note">${(a.daily || []).length} session${(a.daily || []).length === 1 ? '' : 's'} of forward data: short runs are mostly noise. Judge over weeks to months. Paper only, no profits promised.</div>` : ''}`;

  const daily = a.daily || [];
  if (!daily.length) {
    $('chart-body').innerHTML = `<div class="empty mut">The equity curve vs SPY starts after today's first 5-minute bars.</div>`; $('chart-sub').textContent = '';
  } else {
    const ser = [{d: 'start', v: a.cash_start}].concat(daily.map(x => ({d: x.date, v: x.equity})));
    const sp = [{d: 'start', v: a.cash_start}].concat(daily.filter(x => x.spy != null).map(x => ({d: x.date, v: x.spy})));
    $('chart-sub').textContent = `since ${fmtDate(a.forward_start)}`;
    $('chart-body').innerHTML = `<div class="chartbox"><canvas id="cv"></canvas></div>
      <div class="legend"><span><i style="background:var(--teal)"></i>Active (3+/day)</span><span><i style="background:var(--amber)"></i>SPY (buy &amp; hold)</span><span class="dim">end-of-day equity</span></div>
      <div class="readout" id="readout">${ser.length < 3 ? 'Only one session so far — the line appears after the next session.' : 'Touch the chart to see values.'}</div>
      ${(a.intraday_today || []).length ? `<div class="note">Latest session intraday: ${a.intraday_today.length} five-minute equity marks, last ${money(a.intraday_today[a.intraday_today.length - 1][1])} at ${fmtT(a.intraday_today[a.intraday_today.length - 1][0])} ET.</div>` : ''}`;
    drawChart($('cv'), ser, sp, a.cash_start);
  }

  const pos = a.positions || [];
  $('pos-sub').textContent = pos.length ? `${pos.length} open · marked at last 5m close` : '';
  $('pos-body').innerHTML = pos.length ? `<div class="tblwrap"><table class="tbl"><tr><th>SYMBOL</th><th>ENTRY</th><th>MARK</th><th>STOP / TARGET</th><th>UNREAL. P&amp;L</th></tr>
    ${pos.map(p => `<tr><td><b>${esc(p.symbol)}</b>${setupTag(p.setup_type)}<small>${p.shares} sh · in ${fmtT(p.entry_time_et)}</small></td><td>${px2(p.entry_px)}</td><td>${px2(p.mark)}</td><td>${px2(p.stop)}<small>tgt ${px2(p.target)}</small></td><td class="${cls(p.unrealized)}">${smoney(p.unrealized, 0)}<small class="${cls(p.unrealized)}">${spct(p.unrealized_pct, 2)}</small></td></tr>`).join('')}</table></div>
    <div class="note">Marks are the last completed 5-minute close; unrealized P&amp;L assumes the 10 bps exit slippage. All positions are closed at 3:50 PM ET.</div>`
    : `<div class="empty mut">${ready ? 'No positions yet — the active paper trader starts at the open.' : 'No open paper positions right now (flat).'}</div>`;
  if ((a.pending || []).length) $('pos-body').innerHTML += `<div class="note">Queued for the next 5m open: ${a.pending.map(p => `<b>${esc(p.symbol)}</b> (${esc(SETUP_LBL[p.setup_type] || p.setup_type)})`).join(', ')}</div>`;

  const su = a.setups || {};
  const keys = ['orb_breakout', 'vwap_reclaim', 'rsi_dip', 'momentum_pop', 'ranked_quota'];
  $('pend-body').innerHTML = `<div class="tblwrap"><table class="tbl"><tr><th>SETUP</th><th>TRADES</th><th>WIN RATE</th><th>AVG WIN</th><th>AVG LOSS</th><th>TOTAL P&amp;L</th></tr>
    ${keys.map(k => { const v = su[k] || {}; return `<tr><td>${esc(SETUP_LBL[k])}</td><td>${v.n || 0}</td><td>${v.win_rate == null ? '—' : (v.win_rate * 100).toFixed(0) + '%'}</td><td class="up">${v.avg_win == null ? '—' : smoney(v.avg_win, 0)}</td><td class="down">${v.avg_loss == null ? '—' : smoney(v.avg_loss, 0)}</td><td class="${cls(v.total_pnl)}">${v.n ? smoney(v.total_pnl, 0) : '—'}</td></tr>`; }).join('')}</table></div>
    <div class="note">Pure-signal trades fired on their own rules. <b>Quota fill</b> trades were added only to reach the 3/day minimum (checkpoints 10:30, 12:30, 2:30 PM ET). Comparing them shows whether forcing 3 trades a day helps or hurts.</div>`;

  const tr = a.trades || [];
  $('trade-sub').textContent = tr.length ? `${st.n || tr.length} closed` : '';
  $('trade-body').innerHTML = tr.length ? `<div class="list">${tr.slice(0, 30).map(c => `<div class="li"><div><b>${esc(c.symbol)}</b>${setupTag(c.setup_type)}<span class="tag">${esc((c.exit_reason || '').toUpperCase())}</span>${c.late ? '<span class="tag late">LATE</span>' : ''}${c.reconstructed ? '<span class="tag">REBUILT</span>' : ''}<div class="sub">${fmtDT(c.entry_time_et)} → ${fmtT(c.exit_time_et)} ET · held ${c.hold_min} min</div></div><div class="r"><span class="${cls(c.pnl)}"><b>${smoney(c.pnl)}</b></span><div class="sub">${px2(c.entry_px)} → ${px2(c.exit_px)} (${spct(c.pnl_pct, 2)})</div></div></div>`).join('')}</div>`
    + (a.late_trades != null ? (a.late_trades ? `<div class="note"><span class="tag late">LATE</span> ${a.late_trades} of ${st.n || tr.length} closed trades have an entry or exit logged more than 15 min after the fill (the computer paused and caught up). Treat those as weaker evidence.</div>` : '') : (a.late_events ? `<div class="note"><span class="tag late">LATE</span> ${a.late_events} event(s) were logged more than 15 min after their fill time (caught up after a missed run).</div>` : ''))
    + (a.correction_note ? `<div class="note"><span class="tag">CORRECTED</span> ${esc(a.correction_note)}</div>` : '')
    + (a.ledger_check && a.ledger_check.ok === false ? `<div class="note down">Ledger check failed: the trade log and these stats disagree. Treat the numbers as unverified until fixed.</div>` : '')
    : `<div class="empty mut">No closed paper trades yet.</div>`;

  const R = a.rules || {};
  $('bt-body').innerHTML = `<div class="note" style="padding-top:10px">
    <b style="color:#cbd5de">Rules.</b> 18 liquid large caps/ETFs: ${esc((a.universe || []).join(', '))}. Every 5 minutes in market hours, completed 5m bars are scored for four setups: opening-range breakout, VWAP reclaim, RSI(5) dip bounce, momentum pop vs SPY. Fills at the next 5m open ± 10 bps slippage, $0 commission. ${Math.round((R.pos_frac || 0.18) * 100)}% of equity per trade, max ${R.max_pos || 5} open, one entry per symbol per day. Stop ${R.stop_atr || 1.5}×ATR(14), target ${R.target_atr || 2.25}×ATR, everything flat at 3:50 PM ET. Daily loss limit −${Math.round((R.daily_loss_limit || 0.03) * 100)}% halts new entries for the day.<br><br>
    <b style="color:#cbd5de">3/day floor.</b> If fewer than 1 / 2 / 3 entries have happened by 10:30 AM / 12:30 PM / 2:30 PM ET, the highest-ranked symbol by momentum/relative strength is bought and tagged <i>quota fill</i>.<br><br>
    <b style="color:#cbd5de">Backtest check.</b> ${a.backtest_note ? esc(a.backtest_note) : 'Not available.'} Backtests are not forward evidence; this tab shows the forward paper log only.</div>`;
}

/* ---------------- wiring ---------------- */
$('tabs').addEventListener('click', e => { const t = e.target.closest('.tab'); if (t) { TAB = t.dataset.t; render(); } });
setInterval(() => { const n = etNow(); $('clock').textContent = `${pad(n.h)}:${pad(n.m)}:${pad(n.s)} ET`; }, 1000);
setInterval(loadState, 5 * 60 * 1000);
setInterval(() => { if (marketHours() && TAB === 'active') loadState(); }, 60 * 1000);
setInterval(() => { if (marketHours()) loadQuotes(); }, 45 * 1000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) { if (Date.now() - lastLoad > 60000) loadState().then(loadQuotes); else loadQuotes(); } });
window.addEventListener('resize', () => { if (S && S.status === 'live') render(); });
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
loadState().then(loadQuotes);
