// StoreLens web app (SL-01 ASO + SL-02 market). Hash routes: #/home, #/hits, #/game/<store>/<id>, #/pub/<store>/<name>, #/kw/<store>/<cc>/<term> ...
// Redesign 2026-12-03 (owner: "should look very professional and be as functional as this paid service"): light card UI, dropdown menu,
// global search, store + country context, every table sortable / filterable / CSV, charts with axes and hover values.
import { I, icon } from './icons.js';

// ---------- helpers ----------
const $ = (s, el = document) => el.querySelector(s), $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
// SL-06: on the team page (window.SL = {api, key} from storelens/key.bin) every call goes to the relay Worker; a GET that is not in the
// snapshot comes back {pending: id} and is answered by the studio PC within seconds; a POST is an ask (job routes keep their job id).
// a store icon that fails to load (Google's CDN answers some with ORB / SSL errors) is hidden, never shown broken (SL-06 team page test)
document.addEventListener('error', e => { const t = e.target; if (t && t.tagName === 'IMG' && !t.dataset.keep) t.style.visibility = 'hidden'; }, true);
const SL = window.SL || null, ASYNC_POST = new Set(['ai', 'gamereviews', 'kwlookup', 'explore', 'gapcheck', 'crawlpublisher']);
const sfetch = (p, o = {}) => SL ? fetch(SL.api + p, { ...o, headers: { ...(o.headers || {}), 'X-SL-Read': SL.key } }) : fetch(p, o);
const fileUrl = p => SL ? `${SL.api}/files/${p.replace(/^\//, '')}?k=${encodeURIComponent(SL.key)}` : '/' + p.replace(/^\//, '');
async function waitAsk(id) {
  for (let i = 0; i < 400; i++) {
    const j = await (await sfetch(`/api/job?id=${id}`)).json();
    if (j.done) { if (j.error) throw new Error(j.error); return j.result; }
    const st = document.getElementById('status'); if (st && i === 3) st.dataset.wait = 'Asking the studio PC: ' + (j.progress || 'waiting');
    await new Promise(r => setTimeout(r, i < 10 ? 700 : 1500));
  }
  throw new Error('the studio PC did not answer (is the StoreLens bridge running?)');
}
const api = async (n, q = {}) => { const r = await sfetch(`/api/${n}?${new URLSearchParams(q)}`); let j = await r.json(); if (SL && j && j.pending) j = await waitAsk(j.pending); if (j && j.error) throw new Error(j.error); return j; };
const post = async (n, b) => { const j = await (await sfetch(`/api/${n}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) })).json(); return SL && j && j.job && !ASYNC_POST.has(n) ? waitAsk(j.job) : j; };
const num = n => n == null || !isFinite(n) ? null : +n;
const fN = n => { n = num(n); if (n == null) return '<span class="dim">-</span>'; const a = Math.abs(n); return a >= 1e9 ? (n / 1e9).toFixed(1) + 'B' : a >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : a >= 1e4 ? (n / 1e3).toFixed(a >= 1e5 ? 0 : 1) + 'K' : Math.round(n).toLocaleString('en'); };
const fT = n => fN(n).replace(/<[^>]+>/g, '');
const fD = (n, d = 1) => num(n) == null ? '<span class="dim">-</span>' : (Math.round(n * 10 ** d) / 10 ** d).toLocaleString('en');
const money = n => num(n) == null ? '<span class="dim">-</span>' : '$' + fN(n);
const est = (t = 'est.') => `<span class="tag est" title="estimate, not store data">${t}</span>`;
const stars = v => num(v) == null ? '<span class="dim">-</span>' : `<span class="stars">${icon('star')}</span> ${(+v).toFixed(2)}`;
const color = v => v >= 66 ? 'var(--good)' : v >= 33 ? '#d97706' : 'var(--bad)';
const meter = (v, inv) => num(v) == null ? '<span class="dim">-</span>' : `<span class="mbar"><i><b style="width:${v}%;background:${color(inv ? 100 - v : v)}"></b></i>${Math.round(v)}</span>`;
const gName = g => !g ? '-' : g === 'GAME' ? 'All games' : g.replace('GAME_', '').replace(/_/g, ' ').toLowerCase().replace(/^\w/, c => c.toUpperCase());
const ageTxt = a => num(a) == null ? '<span class="dim">?</span>' : a < 1 ? 'today' : a < 60 ? `${Math.round(a)} d` : a < 730 ? `${Math.round(a / 30)} mo` : `${(a / 365).toFixed(1)} yrs`;
const days = (a, b = new Date().toISOString().slice(0, 10)) => a ? (Date.parse(b) - Date.parse(a)) / 864e5 : null;
const lifeTag = l => l ? `<span class="tag ${/Scaling/.test(l) ? 'good' : /Cooling|Dead/.test(l) ? 'bad' : /CPI/.test(l) ? 'acc' : ''}">${esc(l)}</span>` : '';
// real data only (owner 2026-12-03 "all info should be real"): revenue shows as the real best grossing rank; nothing is modelled
const grossTxt = r => r.grossBest ? `<b>#${r.grossBest.rank}</b> <span class="dim">${esc(r.grossBest.country.toUpperCase())} ${r.grossBest.chart.endsWith('/GAME') ? 'all games' : gName(r.grossBest.chart.split('/')[1]).toLowerCase()}</span>` : '<span class="dim">not in a grossing chart</span>';
const ipdCell = r => r.store === 'apple' && num(r.ipd) == null ? '<span class="dim" title="the App Store publishes no install counts">not published</span>' : num(r.ipd) != null ? `${fN(r.ipd)}` : '<span class="dim" title="installs per day = the Play counter on two crawl days; one reading so far">needs 2 days</span>';
const appImg = (u, cls = '') => `<img class="${cls}" src="${esc(u || '')}" loading="lazy" alt="" onerror="this.style.visibility='hidden'">`;
const gLink = (store, id) => `#/game/${store}/${encodeURIComponent(id)}`;
const gCell = r => `<div class="gc">${appImg(r.icon)}<div><a class="t" href="${gLink(r.store || S.store, r.appId || r.app_id)}">${esc(r.title || r.appId)}</a>${r.hitFactory ? ' <span class="tag hf">hit factory</span>' : ''}${r.ours ? ' <span class="tag acc">ours</span>' : ''}<div class="d">${r.developer ? `<a href="#/pub/${r.store || S.store}/${encodeURIComponent(r.developer)}" style="color:inherit">${esc(r.developer)}</a>` : ''}</div></div></div>`;
const toast = t => { const d = document.createElement('div'); d.className = 'note'; d.style.cssText = 'position:fixed;right:20px;bottom:20px;z-index:50;max-width:420px'; d.textContent = t; document.body.append(d); setTimeout(() => d.remove(), 5000); };

function spark(vals, rank) {
  const v = (vals || []).map(x => x == null ? null : rank ? (x === 0 ? 201 : x) : x), ok = v.filter(x => x != null);
  if (ok.length < 2) return '<span class="dim" style="font-size:11px">needs 2 days</span>';
  const mn = Math.min(...ok), mx = Math.max(...ok), W = 96, H = 26, y = x => mx === mn ? H / 2 : rank ? 3 + (x - mn) / (mx - mn) * (H - 6) : H - 3 - (x - mn) / (mx - mn) * (H - 6);
  const pts = v.map((x, i) => x == null ? null : `${(i / (v.length - 1) * W).toFixed(1)},${y(x).toFixed(1)}`).filter(Boolean).join(' ');
  const up = rank ? ok[ok.length - 1] <= ok[0] : ok[ok.length - 1] >= ok[0];
  return `<svg class="spark" viewBox="0 0 ${W} ${H}"><polyline fill="none" stroke="${up ? '#16a34a' : '#dc2626'}" stroke-width="1.8" points="${pts}"/></svg>`;
}

/** line chart with axes, grid, area, markers and a hover tooltip. series = [{name, color, pts:[{x:'YYYY-MM-DD', y}]}] */
const CHARTS = new Map(); let chartN = 0;
function lineChart(series, o = {}) {
  const pts = series.flatMap(s => s.pts.filter(p => num(p.y) != null));
  if (pts.length < 2) return `<div class="empty">${esc(o.empty || 'The history line starts with the second crawl day.')}</div>`;
  const id = 'c' + (++chartN), xs = [...new Set(pts.map(p => p.x))].sort(), ys = pts.map(p => p.y);
  let mn = Math.min(...ys), mx = Math.max(...ys); if (o.zero !== false && mn > 0 && !o.invert) mn = 0; if (mn === mx) { mx = mn + 1; }
  const W = 900, H = 230, L = 56, R = 14, T = 14, B = 26, X = x => L + (xs.length === 1 ? .5 : xs.indexOf(x) / (xs.length - 1)) * (W - L - R);
  const Y = y => o.invert ? T + (y - mn) / (mx - mn) * (H - T - B) : H - B - (y - mn) / (mx - mn) * (H - T - B);
  const ticks = [0, .25, .5, .75, 1].map(t => mn + t * (mx - mn));
  const fmt = o.fmt || (v => fT(v));
  let g = ticks.map(t => `<line x1="${L}" x2="${W - R}" y1="${Y(t)}" y2="${Y(t)}" stroke="#eef0f3"/><text x="${L - 8}" y="${Y(t) + 3}" text-anchor="end">${esc(fmt(t))}</text>`).join('');
  const step = Math.max(1, Math.ceil(xs.length / 7));
  g += xs.map((x, i) => i % step === 0 || i === xs.length - 1 ? `<text x="${X(x)}" y="${H - 8}" text-anchor="middle">${x.slice(5)}</text>` : '').join('');
  g += (o.markers || []).filter(m => xs.includes(m.x)).map(m => `<line x1="${X(m.x)}" x2="${X(m.x)}" y1="${T}" y2="${H - B}" stroke="#c7d2fe" stroke-dasharray="3 3"/><rect x="${X(m.x) - 20}" y="${T - 2}" width="40" height="14" rx="4" fill="#111827"/><text x="${X(m.x)}" y="${T + 8}" text-anchor="middle" style="fill:#fff;font-size:9.5px">${esc(m.label.slice(0, 7))}</text>`).join('');
  const cols = ['#4f46e5', '#16a34a', '#ea580c', '#0891b2', '#9333ea'];
  series.forEach((s, i) => {
    const p = s.pts.filter(q => num(q.y) != null), c = s.color || cols[i % 5];
    const line = p.map(q => `${X(q.x)},${Y(q.y)}`).join(' ');
    if (i === 0 && !o.invert) g += `<polygon fill="${c}" opacity=".08" points="${X(p[0].x)},${H - B} ${line} ${X(p[p.length - 1].x)},${H - B}"/>`;
    g += `<polyline fill="none" stroke="${c}" stroke-width="2.2" points="${line}"/>` + p.map(q => `<circle cx="${X(q.x)}" cy="${Y(q.y)}" r="2.6" fill="${c}"/>`).join('');
  });
  CHARTS.set(id, { xs, series, X, W, fmt, label: o.label || '' });
  return `<div class="chartbox" data-chart="${id}"><svg class="lc" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">${g}<line class="hv" x1="0" x2="0" y1="${T}" y2="${H - B}" stroke="#9ca3af" style="display:none"/></svg><div class="tip"></div></div>`;
}
function bindCharts(root = document) {
  $$('[data-chart]', root).forEach(box => {
    const c = CHARTS.get(box.dataset.chart); if (!c || box._b) return; box._b = 1;
    const svg = $('svg', box), tip = $('.tip', box), hv = $('.hv', box);
    svg.addEventListener('mousemove', e => {
      const r = svg.getBoundingClientRect(), x = (e.clientX - r.left) / r.width * c.W;
      let best = 0; c.xs.forEach((d, i) => { if (Math.abs(c.X(d) - x) < Math.abs(c.X(c.xs[best]) - x)) best = i; });
      const d = c.xs[best];
      tip.innerHTML = `<b>${d}</b><br>${c.series.map(s => { const p = s.pts.find(q => q.x === d); return `${esc(s.name)}: ${p && num(p.y) != null ? esc(c.fmt(p.y)) : '-'}`; }).join('<br>')}`;
      tip.style.display = 'block'; tip.style.left = (c.X(d) / c.W * r.width) + 'px'; tip.style.top = '30px';
      hv.setAttribute('x1', c.X(d)); hv.setAttribute('x2', c.X(d)); hv.style.display = '';
    });
    svg.addEventListener('mouseleave', () => { tip.style.display = 'none'; hv.style.display = 'none'; });
  });
}

/** table: sortable (click header), filter box, CSV export. cols [{k, t, num, f(row)->html, v(row)->value for sort / csv}] */
function table(el, rows, cols, opt = {}) {
  let sortK = opt.sort || null, dir = opt.dir || (opt.sort && (cols.find(c => c.k === opt.sort) || {}).num ? -1 : 1), filt = '', limit = opt.page || 100;
  const val = (r, c) => c.v ? c.v(r) : r[c.k];
  const draw = () => {
    let rs = rows.filter(r => !filt || cols.some(c => String(val(r, c) ?? '').toLowerCase().includes(filt)));
    if (sortK) { const c = cols.find(x => x.k === sortK); rs = [...rs].sort((a, b) => { const x = val(a, c), y = val(b, c); if (x == null && y == null) return 0; if (x == null) return 1; if (y == null) return -1; return (x > y ? 1 : x < y ? -1 : 0) * dir; }); }
    $('tbody', el).innerHTML = rs.slice(0, limit).map(r => `<tr class="${opt.rowClass ? opt.rowClass(r) : ''}">${cols.map(c => `<td class="${c.num ? 'num' : ''}">${c.f ? c.f(r) : esc(r[c.k])}</td>`).join('')}</tr>`).join('')
      || `<tr><td colspan="${cols.length}"><div class="empty">${esc(opt.empty || 'No rows.')}</div></td></tr>`;
    $('.cnt', el).textContent = `${Math.min(limit, rs.length)} of ${rs.length}`;
    $('.more', el).style.display = rs.length > limit ? '' : 'none';
    $$('th', el).forEach(th => { th.classList.toggle('sorted', th.dataset.k === sortK); th.classList.toggle('asc', th.dataset.k === sortK && dir === 1); });
    if (opt.after) opt.after(el);
  };
  el.innerHTML = `<div class="tw"><div class="tt">${opt.tools || ''}<span class="sp"></span><span class="cnt"></span><input type="search" class="flt" placeholder="Filter" style="width:170px"><button class="btn ghost small csv">${icon('download')} CSV</button></div>
    <div style="overflow:auto"><table><thead><tr>${cols.map(c => `<th class="${c.num ? 'num' : ''}" data-k="${c.k}">${esc(c.t)}</th>`).join('')}</tr></thead><tbody></tbody></table></div>
    <div class="more" style="padding:10px;text-align:center;display:none"><button class="btn ghost small">Show more</button></div></div>`;
  $('.flt', el).oninput = e => { filt = e.target.value.toLowerCase(); draw(); };
  $$('th', el).forEach(th => th.onclick = () => { const k = th.dataset.k; dir = sortK === k ? -dir : (cols.find(c => c.k === k).num ? -1 : 1); sortK = k; draw(); });
  $('.more button', el).onclick = () => { limit += 200; draw(); };
  $('.csv', el).onclick = () => {
    const q = x => `"${String(x ?? '').replace(/"/g, '""')}"`;
    const csv = [cols.filter(c => c.t).map(c => q(c.t)).join(','), ...rows.map(r => cols.filter(c => c.t).map(c => q(val(r, c))).join(','))].join('\r\n');
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv' })); a.download = `storelens_${opt.name || 'table'}_${new Date().toISOString().slice(0, 10)}.csv`; a.click();
  };
  draw(); return { draw };
}
async function job(id, onTick) { for (;;) { const j = await api('job', { id }); onTick && onTick(j); if (!j || j.done) return j; await new Promise(r => setTimeout(r, 1500)); } }
const seg = (id, opts, cur) => `<div class="seg" id="${id}">${opts.map(([v, t]) => `<button data-v="${esc(v)}" class="${String(v) === String(cur) ? 'on' : ''}">${esc(t)}</button>`).join('')}</div>`;
const onSeg = (id, fn) => $$(`#${id} button`).forEach(b => b.onclick = () => { $$(`#${id} button`).forEach(x => x.classList.toggle('on', x === b)); fn(b.dataset.v); });
const countrySel = (id, cur) => `<select id="${id}">${(MS.countries || ['us']).map(c => `<option value="${c}" ${c === cur ? 'selected' : ''}>${c.toUpperCase()}</option>`).join('')}</select>`;
const genreSel = (id, cur, all = true) => `<select id="${id}">${(MS.categories || []).filter(g => all || g !== 'GAME').map(g => `<option value="${g}" ${g === cur ? 'selected' : ''}>${gName(g)}</option>`).join('')}</select>`;
const ph = (title, sub, right = '') => `<div class="ph"><div><h1>${title}</h1>${sub ? `<p>${sub}</p>` : ''}</div><span class="sp"></span>${right}</div>`;
const allCountries = () => CFG.countriesAll || MS.countries || ['us'];

// ---------- state + navigation ----------
const S = { store: localStorage.sl_store || 'play', country: localStorage.sl_country || 'us', game: localStorage.sl_game || 'RailEmpire' };
let CFG = { apps: [] }, MS = { countries: ['us'], categories: ['GAME'] };
const NAV = [
  ['home', 'Home', 'home'],
  ['Market', [['hits', 'Possible hits', 'flame', 'Breakouts: rank climb, installs per day, age'], ['newrel', 'New releases', 'sparkle', 'Recently released games and how fast they grow'],
    ['opp', 'Category opportunity', 'target', 'Big prize and an open chart: where to build'], ['trends', 'Trending topics', 'up', 'Mechanics and title words rising in the charts'],
    ['topcharts', 'Top charts', 'charts', 'Every game category, free + grossing, 6 countries'], ['pubs', 'Publishers', 'building', 'Who ships hits: games, installs, grossing ranks'],
    ['transfers', 'Transfers', 'swap', 'Games that changed owner (acquisitions)'], ['cpi', 'CPI', 'target', 'What an install costs: genre x country, game types, live status']]],
  ['Keywords', [['kw', 'Keyword lookup', 'explorer', 'Any keyword: popularity, difficulty, who ranks'], ['kwx', 'Keyword explorer', 'sparkle', 'Expand a seed into scored keyword ideas'],
    ['kwt', 'Tracked keywords', 'list', 'Every keyword we follow, research or our games']]],
  ['Our games', [['portfolio', 'Portfolio', 'gamepad', 'Our live games: installs, ratings, ranks, alerts'], ['aso', 'Keyword ranks', 'keywords', 'Where our games rank, per keyword'],
    ['comp', 'Competitors', 'competitors', 'Rivals of each of our games'], ['gap', 'Keyword gap', 'gap', 'Phrases rivals use that our listing lacks'],
    ['reviews', 'Reviews', 'reviews', 'Review themes: ours and rivals'], ['audit', 'Listing audit', 'audit', 'Our store texts vs Play rules and keywords']]],
  ['AI', [['articles', 'Articles for LinkedIn', 'reviews', 'Store reports from StoreLens facts, with charts and a poll'], ['aiwriter', 'ASO Writer', 'audit', 'Title, short and full description for any game'],
    ['aiaudit', 'ASO Auditor', 'gap', 'Findings and exact fixes for a live listing'], ['aiideas', 'AI Ideas', 'sparkle', 'Concepts from live market evidence'], ['aichat', 'AI Chat', 'explorer', 'Ask about the market, answered from StoreLens data']]],
  ['watch', 'Watchlist', 'star'],
];
function drawNav(route) {
  $('#menu').innerHTML = NAV.map(n => Array.isArray(n[1])
    ? `<div class="${n[1].some(i => i[0] === route) ? 'on' : ''}"><button>${esc(n[0])} ${icon('chev')}</button><div class="dd">${n[1].map(([r, t, ic, d]) => `<a href="#/${r}" class="${r === route ? 'on' : ''}">${I[ic]}<div><b>${esc(t)}</b><small>${esc(d)}</small></div></a>`).join('')}</div></div>`
    : `<div class="${n[0] === route ? 'on' : ''}"><button onclick="location.hash='#/${n[0]}'">${esc(n[1])}</button></div>`).join('');
}
const view = () => $('#view');
const gameSel = () => `<select id="gSel">${CFG.apps.map(a => `<option ${a.name === S.game ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}</select>`;
const bindGameSel = fn => { $('#gSel').onchange = e => { S.game = localStorage.sl_game = e.target.value; fn(); }; };
const appCfg = () => CFG.apps.find(a => a.name === S.game) || CFG.apps[0];
const verdictTag = v => `<span class="tag ${/^Build/.test(v) ? 'good' : /Fortress/.test(v) ? 'hf' : /Churn/.test(v) ? 'bad' : ''}">${esc(v)}</span>`;

// ---------- pages ----------
const P = {};

P.home = async () => {
  const [h, o, t, n, x, pf] = await Promise.all([api('hits', { store: S.store, country: S.country, chart: 'TOP_FREE/GAME', limit: 200 }), api('opportunity', { store: S.store, country: S.country }),
    api('trends', { store: S.store, country: S.country, window: 7 }), api('newreleases', { store: S.store, days: 30, min: 10000 }), api('transfers'), api('overview')]);
  const builds = (o.rows || []).filter(r => /^Build|^Prize/.test(r.verdict));
  view().innerHTML = `<div class="hero"><h1>Market today</h1><p>${S.store === 'play' ? 'Google Play' : 'App Store'} · ${S.country.toUpperCase()} · snapshot ${esc(h.day || 'none yet')} · ${fT(MS.catalog)} games in the catalog · ${MS.daysPlay} day(s) of history</p>
    <div class="bigsearch"><input type="search" id="hk" placeholder="Research any keyword, e.g. train tycoon"><button class="btn" id="hkGo">${icon('explorer')} Look up keyword</button></div></div>
    <div class="card" style="margin-bottom:14px"><div class="kpis">
      <div class="kpi"><div class="k">Possible hits (top free)</div><div class="v">${(h.rows || []).filter(r => r.hit).length}</div><div class="s">score 70+ in the top 200</div></div>
      <div class="kpi"><div class="k">New releases, 30 days</div><div class="v">${(n.rows || []).length}</div><div class="s">10K+ installs, seen in a chart</div></div>
      <div class="kpi"><div class="k">Categories to build in</div><div class="v">${builds.length}</div><div class="s">${esc(builds.slice(0, 3).map(b => gName(b.cat)).join(', ') || '-')}</div></div>
      <div class="kpi"><div class="k">Transfers detected</div><div class="v">${(x.rows || []).length}</div><div class="s">games that changed owner</div></div>
      <div class="kpi"><div class="k">Our live games</div><div class="v">${pf.length}</div><div class="s">${fT(pf.reduce((s, a) => s + (((a.stores[0] || {}).last || {}).installs_max || 0), 0))} installs total</div></div></div></div>
    <div class="grid g2">
      <div class="card"><div class="ch"><h3>Possible hits</h3><small>top free, all games</small><span class="sp"></span><a href="#/hits">All hits</a></div><div class="hl compact">${(h.rows || []).slice(0, 6).map(hitRow).join('') || '<div class="empty">No crawl yet.</div>'}</div></div>
      <div class="grid" style="align-content:start">
        <div class="card"><div class="ch"><h3>Rising mechanics</h3><small>${esc(t.before ? `${t.before} -> ${t.day}` : "in today's charts")}</small><span class="sp"></span><a href="#/trends">All trends</a></div><div class="cb">
          <table><tbody>${(t.mechanics || []).slice(0, 7).map(m => `<tr><td><b>${esc(m.topic)}</b></td><td class="num">${m.games} games</td><td class="num">best #${m.bestRank}</td><td class="num">${m.deltaGames == null ? '' : m.deltaGames > 0 ? `<span class="up">+${m.deltaGames}</span>` : m.deltaGames}</td></tr>`).join('')}</tbody></table></div></div>
        <div class="card"><div class="ch"><h3>Category opportunity</h3><small>${S.country.toUpperCase()}</small><span class="sp"></span><a href="#/opp">All categories</a></div><div class="cb">
          <table><tbody>${(o.rows || []).slice(0, 6).map(r => `<tr><td><b>${gName(r.cat)}</b></td><td>${verdictTag(r.verdict)}</td><td class="num">${meter(r.score)}</td><td class="num">${fN(r.prize)} <span class="dim">median installs</span></td></tr>`).join('')}</tbody></table></div></div>
      </div></div>
    <div class="card" style="margin-top:14px"><div class="ch"><h3>New releases scaling</h3><small>last 30 days, by installs per day</small><span class="sp"></span><a href="#/newrel">All new releases</a></div><div id="hN"></div></div>`;
  $('#hkGo').onclick = () => { const v = $('#hk').value.trim(); if (v) location.hash = `#/kw/${S.store}/${S.country}/${encodeURIComponent(v)}`; };
  $('#hk').onkeydown = e => { if (e.key === 'Enter') $('#hkGo').click(); };
  table($('#hN'), (n.rows || []).slice(0, 10), newRelCols(), { name: 'home_new', sort: 'installs' });
};

function hitRow(h) {
  const climb = h.climb > 0 ? `<span class="up">${icon('up')} +${h.climb} ranks</span>` : h.climb < 0 ? `<span class="down">${icon('down')} ${h.climb}</span>` : '';
  return `<div class="hr"><div class="rk">#${h.rank}</div>${appImg(h.icon)}<div><div class="t"><a href="${gLink(h.store, h.appId)}" style="color:inherit">${esc(h.title)}</a>${h.hit ? `<span class="tag hit">${icon('flame')} possible hit</span>` : ''}${h.hitFactory ? '<span class="tag hf">hit factory</span>' : ''}${h.modes.includes('new') ? '<span class="tag good">new &amp; rising</span>' : ''}${h.modes.includes('super') ? '<span class="tag acc">super growth</span>' : ''}${h.modes.includes('fake') ? '<span class="tag bad">fake-out?</span>' : ''}</div>
    <div class="m">by <a href="#/pub/${h.store}/${encodeURIComponent(h.developer || '')}">${esc(h.developer || '?')}</a> · ${gName(h.genre)} · released ${ageTxt(h.age)} ago · confidence <b>${h.confidence}</b></div>
    <div class="sig">${climb}${h.days ? `<span>climbing ${h.days} day${h.days > 1 ? 's' : ''}</span>` : ''}${h.accel != null ? `<span class="chip">install accel ${fD(h.accel, 2)}x</span>` : ''}${lifeTag(h.lifecycle)}</div></div>
    <div class="num"><b>${ipdCell(h)}</b><small>installs / day</small></div><div class="num n-inst"><b>${fN(h.installs)}</b><small>installs</small></div>
    <div class="num n-rev"><b>${h.grossBest ? '#' + h.grossBest.rank + ' ' + h.grossBest.country.toUpperCase() : '-'}</b><small>top grossing</small></div><div class="score"><b>${h.score}</b><small>score</small><div>${spark(h.spark, true)}</div></div></div>`;
}

P.hits = async (q = {}) => {
  const st = { country: q.country || S.country, kind: q.kind || 'TOP_FREE', genre: q.genre || 'GAME', mode: q.mode || '' };
  view().innerHTML = ph('Possible hits', "Games breaking out now: rank climb over 7 days, consecutive days climbing, installs per day (Google Play counter), install acceleration and release age, scored 0-100.") +
    `<div class="bar"><span class="lbl">Mode</span>${seg('hM', [['', 'All'], ['new', 'New & Rising'], ['super', 'Super Growth'], ['fake', 'Fake-outs']], st.mode)}<span class="lbl">Chart</span>${seg('hK', [['TOP_FREE', 'Top free'], ['GROSSING', 'Top grossing']], st.kind)}
    <span class="lbl">Country</span>${countrySel('hC', st.country)}<span class="lbl">Category</span>${genreSel('hG', st.genre)}<span class="sp"></span><span class="dim" id="hInfo"></span></div><div id="hNote"></div><div class="card hl" id="hL"><div class="skel"></div></div>`;
  const draw = async () => {
    const r = await api('hits', { store: S.store, country: st.country, chart: `${st.kind}/${st.genre}`, mode: st.mode, limit: 200 });
    $('#hInfo').textContent = r.day ? `snapshot ${r.day}${r.before ? ' vs ' + r.before : ''} · ${r.historyDays} day(s) of history · ${r.rows.length} games` : '';
    $('#hNote').innerHTML = r.note ? `<div class="note">${esc(r.note)}</div>` : '';
    $('#hL').innerHTML = r.rows.map(hitRow).join('') || `<div class="empty">${esc(r.note || 'No games for this filter.')}</div>`;
  };
  onSeg('hM', v => { st.mode = v; draw(); }); onSeg('hK', v => { st.kind = v; draw(); });
  $('#hC').onchange = e => { st.country = e.target.value; draw(); }; $('#hG').onchange = e => { st.genre = e.target.value; draw(); };
  await draw();
};

P.topcharts = async (q = {}) => {
  const st = { country: q.country || S.country, kind: q.kind || 'TOP_FREE', genre: q.genre || 'GAME' };
  view().innerHTML = ph('Top charts', "Every game chart we crawl, with the change since the previous crawl day and each game's installs and growth.") +
    `<div class="bar">${seg('cK', [['TOP_FREE', 'Top free'], ['GROSSING', 'Top grossing']], st.kind)}<span class="lbl">Country</span>${countrySel('cC', st.country)}<span class="lbl">Category</span>${genreSel('cG', st.genre)}</div><div id="cT"><div class="skel"></div></div>`;
  const draw = async () => {
    const r = await api('hits', { store: S.store, country: st.country, chart: `${st.kind}/${st.genre}`, limit: 200 });
    table($('#cT'), r.rows, [
      { k: 'rank', t: '#', num: 1 }, { k: 'title', t: 'Game', f: gCell, v: x => x.title },
      { k: 'climb', t: 'Change', num: 1, f: x => !r.before ? '<span class="dim">2nd day</span>' : x.rankBefore == null ? '<span class="up">new</span>' : x.climb > 0 ? `<span class="up">${icon('up')} ${x.climb}</span>` : x.climb < 0 ? `<span class="down">${icon('down')} ${-x.climb}</span>` : '<span class="dim">=</span>' },
      { k: 'installs', t: 'Installs', num: 1, f: x => fN(x.installs) }, { k: 'ipd', t: 'Installs / day', num: 1, f: ipdCell, v: x => x.ipd },
      { k: 'gross', t: 'Top grossing', num: 1, f: x => grossTxt(x), v: x => x.grossBest ? x.grossBest.rank : null }, { k: 'rating', t: 'Rating', num: 1, f: x => stars(x.rating) },
      { k: 'age', t: 'Age', num: 1, f: x => ageTxt(x.age) }, { k: 'lifecycle', t: 'Stage', f: x => lifeTag(x.lifecycle) },
    ], { name: 'chart', sort: 'rank', dir: 1, page: 200, tools: `<span class="dim">${esc(r.day || '')}${r.before ? ' vs ' + r.before : ''}</span>` });
  };
  onSeg('cK', v => { st.kind = v; draw(); }); $('#cC').onchange = e => { st.country = e.target.value; draw(); }; $('#cG').onchange = e => { st.genre = e.target.value; draw(); };
  await draw();
};

const newRelCols = () => [
  { k: 'title', t: 'Game', f: gCell, v: x => x.title }, { k: 'genre', t: 'Genre', f: x => gName(x.genre) }, { k: 'released', t: 'Released' },
  { k: 'installs', t: 'Installs', num: 1, f: x => x.store === 'apple' ? '<span class="dim">not published</span>' : fN(x.installs) },
  { k: 'ipd', t: 'Installs / day', num: 1, f: ipdCell, v: x => x.ipd }, { k: 'gross', t: 'Top grossing', num: 1, f: x => grossTxt(x), v: x => x.grossBest ? x.grossBest.rank : null },
  { k: 'bestRank', t: 'Best rank', num: 1, f: x => x.bestRank ? `#${x.bestRank} <span class="dim">${esc((((x.where || [])[0] || {}).country || '').toUpperCase())}</span>` : '-' },
  { k: 'charts', t: 'Charts', num: 1 }, { k: 'rating', t: 'Rating', num: 1, f: x => stars(x.rating) }, { k: 'lifecycle', t: 'Stage', f: x => lifeTag(x.lifecycle) }];
P.newrel = async (q = {}) => {
  const st = { days: q.days || '30', min: q.min || '10000', genre: q.genre || '', cc: '' };
  view().innerHTML = ph('New releases', 'Games released recently that already appear in a chart, with their real install count (Google Play counter) and, from the 2nd crawl day, real installs per day.') +
    `<div class="bar"><span class="lbl">Released</span>${seg('nD', [['7', '7 days'], ['30', '30 days'], ['90', '90 days'], ['365', '1 year']], st.days)}<span class="lbl">Genre</span><select id="nG"><option value="">All genres</option>${(MS.categories || []).filter(g => g !== 'GAME').map(g => `<option value="${g}">${gName(g)}</option>`).join('')}</select>
    <span class="lbl">Min installs</span><input type="number" id="nM" value="${st.min}" style="width:110px"><span class="lbl">Charting in</span><select id="nC"><option value="">any country</option>${MS.countries.map(c => `<option value="${c}">${c.toUpperCase()}</option>`).join('')}</select></div><div id="nT"><div class="skel"></div></div>`;
  const draw = async () => { const r = await api('newreleases', { store: S.store, days: st.days, genre: st.genre, min: st.min, country: st.cc }); table($('#nT'), r.rows, newRelCols(), { name: 'new_releases', sort: 'installs', empty: 'No games for this filter yet.' }); };
  onSeg('nD', v => { st.days = v; draw(); }); $('#nG').onchange = e => { st.genre = e.target.value; draw(); }; $('#nM').onchange = e => { st.min = e.target.value; draw(); }; $('#nC').onchange = e => { st.cc = e.target.value; draw(); };
  await draw();
};

P.opp = async (q = {}) => {
  const st = { country: q.country || S.country };
  view().innerHTML = ph('Category opportunity', 'Where the prize is worth the fight, from store data only. Prize = median installs (Google Play counter) of the top-50 grossing games; turnover = how much of the top-50 free chart changed hands in 7 days; hit-factory share = how much of the grossing top 50 belongs to publishers with 3+ games over 10M installs. Build = big prize, open chart; Fortress = big prize, locked chart; Churn trap = open but small; Backwater = neither.') +
    `<div class="bar"><span class="lbl">Country</span>${countrySel('oC', st.country)}<span class="sp"></span><span class="dim" id="oI"></span></div><div id="oN"></div><div id="oT"><div class="skel"></div></div>`;
  const draw = async () => {
    const r = await api('opportunity', { store: S.store, country: st.country });
    $('#oI').textContent = `${r.day || ''}${r.before ? ' vs ' + r.before : ''}`; $('#oN').innerHTML = r.note ? `<div class="note">${esc(r.note)}</div>` : '';
    table($('#oT'), r.rows || [], [
      { k: 'cat', t: 'Category', f: x => `<b>${gName(x.cat)}</b>` }, { k: 'verdict', t: 'Verdict', f: x => verdictTag(x.verdict) }, { k: 'score', t: 'Opportunity', num: 1, f: x => meter(x.score) },
      { k: 'prize', t: 'Grossing top 50: median installs', num: 1, f: x => fN(x.prize) },
      { k: 'hitFactoryShare', t: 'Hit-factory share', num: 1, f: x => x.hitFactoryShare == null ? '-' : Math.round(100 * x.hitFactoryShare) + '%' },
      { k: 'youngInGrossing', t: 'Under 1 year in grossing top 50', num: 1, f: x => `${x.youngInGrossing} <span class="dim">of ${x.grossingN}</span>` },
      { k: 'turnover', t: 'Turnover 7 d', num: 1, f: x => x.turnover == null ? '<span class="dim">2nd day</span>' : Math.round(100 * x.turnover) + '%' },
      { k: 'entries', t: 'Entries / exits', num: 1, f: x => x.entries == null ? '-' : `${x.entries} / ${x.exits}` }, { k: 'netRank', t: 'Net rank', num: 1, f: x => x.netRank ?? '-' },
      { k: 'top3', t: 'Top grossing', f: x => `<div style="display:flex;gap:4px">${x.top3.map(t => `<a href="${gLink(S.store, t.appId)}" title="${esc(t.title)}">${appImg(t.icon, 'ic')}</a>`).join('')}</div>`, v: x => x.top3.map(t => t.title).join(' | ') },
      { k: 'b', t: '', f: x => `<button class="btn ghost small brief" data-g="${x.cat}">${icon('sparkle')} Idea brief</button>`, v: () => '' },
    ], { name: 'opportunity', sort: 'score', after: el => $$('.brief', el).forEach(b => b.onclick = () => ideaBrief({ genre: b.dataset.g, country: st.country })) });
  };
  $('#oC').onchange = e => { st.country = e.target.value; draw(); }; await draw();
};

P.trends = async (q = {}) => {
  const st = { country: q.country || S.country, type: q.type || 'mechanics', window: q.window || '7' };
  view().innerHTML = ph('Trending topics', 'Mechanics, title words and genres in the top free charts of every game category: how many games use them, their average rank and the change over the window.') +
    `<div class="bar">${seg('tY', [['mechanics', 'Mechanics'], ['keywords', 'Title words'], ['genres', 'Genres']], st.type)}<span class="lbl">Window</span>${seg('tW', [['3', '3 d'], ['7', '7 d'], ['14', '14 d'], ['30', '30 d']], st.window)}<span class="lbl">Country</span>${countrySel('tC', st.country)}</div><div id="tN"></div><div id="tT"><div class="skel"></div></div>`;
  const draw = async () => {
    const r = await api('trends', { store: S.store, country: st.country, window: st.window });
    $('#tN').innerHTML = r.note ? `<div class="note">${esc(r.note)}</div>` : '';
    table($('#tT'), r[st.type] || [], [
      { k: 'topic', t: 'Topic', f: x => `<b>${esc(st.type === 'genres' ? gName(x.topic) : x.topic)}</b>` }, { k: 'games', t: 'Games in charts', num: 1 },
      { k: 'deltaGames', t: 'Change', num: 1, f: x => x.deltaGames == null ? '<span class="dim">2nd day</span>' : x.deltaGames > 0 ? `<span class="up">+${x.deltaGames}</span>` : x.deltaGames < 0 ? `<span class="down">${x.deltaGames}</span>` : '=' },
      { k: 'newGames', t: 'New games', num: 1, f: x => x.newGames ?? '-' }, { k: 'avgRank', t: 'Avg rank', num: 1 },
      { k: 'deltaAvgRank', t: 'Avg rank change', num: 1, f: x => x.deltaAvgRank == null ? '-' : x.deltaAvgRank > 0 ? `<span class="up">+${x.deltaAvgRank}</span>` : `<span class="down">${x.deltaAvgRank}</span>` },
      { k: 'bestRank', t: 'Best', num: 1, f: x => '#' + x.bestRank },
      { k: 'sample', t: 'Top games', f: x => x.sample.slice(0, 4).map(s => `<a href="${gLink(S.store, s.appId)}">${esc(s.title)}</a> <span class="dim">#${s.rank}</span>`).join(' · '), v: x => x.sample.map(s => s.title).join(' | ') },
    ], { name: 'trends', sort: r.before ? 'deltaGames' : 'games' });
  };
  onSeg('tY', v => { st.type = v; draw(); }); onSeg('tW', v => { st.window = v; draw(); }); $('#tC').onchange = e => { st.country = e.target.value; draw(); };
  await draw();
};

P.pubs = async () => {
  view().innerHTML = ph('Publishers', 'Every publisher seen in the charts: games, new games this week, installs and installs per day (Google Play counter), games in a grossing chart and the best grossing rank. Hit factory = 3+ games with 10M+ installs.') +
    `<div class="bar"><input type="search" id="pQ" placeholder="Search publisher" style="width:280px"><button class="btn ghost" id="pGo">${icon('explorer')} Search</button></div><div id="pT"><div class="skel"></div></div>`;
  const draw = async () => {
    const r = await api('publishers', { store: S.store, q: $('#pQ').value, limit: 500 });
    table($('#pT'), r.rows, [
      { k: 'developer', t: 'Publisher', f: x => `<a href="#/pub/${S.store}/${encodeURIComponent(x.developer)}"><b>${esc(x.developer)}</b></a>${x.hitFactory ? ' <span class="tag hf">hit factory</span>' : ''}` },
      { k: 'games', t: 'Games', num: 1 }, { k: 'new7', t: 'New 7 d', num: 1 }, { k: 'installs', t: 'Installs', num: 1, f: x => fN(x.installs) }, { k: 'ipd', t: 'Installs / day', num: 1, f: x => fN(x.ipd) },
      { k: 'pubrev', t: 'Published revenue', num: 1, f: x => revCell(x.publishedRevenue), v: x => x.publishedRevenue && x.publishedRevenue.length ? x.publishedRevenue[0].value : -1 }, { k: 'grossingGames', t: 'Games in a grossing chart', num: 1 }, { k: 'bestGross', t: 'Best grossing rank', num: 1, f: x => x.bestGross ? '#' + x.bestGross : '-', v: x => x.bestGross == null ? null : -x.bestGross }, { k: 'big', t: 'Games 10M+', num: 1 },
      { k: 'top', t: 'Top game', f: x => x.top ? `<a href="${gLink(S.store, x.top.appId)}">${esc(x.top.title)}</a>` : '', v: x => x.top && x.top.title },
    ], { name: 'publishers', sort: 'ipd' });
  };
  $('#pGo').onclick = draw; $('#pQ').onkeydown = e => { if (e.key === 'Enter') draw(); }; await draw();
};

P.transfers = async () => {
  const r = await api('transfers');
  view().innerHTML = ph('Transfers', 'A game moving to another developer account: the strongest sign of an acquisition or a studio sale. Detected when the developer id of a package changes between two crawl days.') + '<div id="xT"></div>';
  table($('#xT'), r.rows, [{ k: 'title', t: 'Game', f: x => gCell({ ...x, appId: x.app_id, developer: x.new_dev }), v: x => x.title }, { k: 'prev_dev', t: 'Previous owner' }, { k: 'new_dev', t: 'New owner' },
    { k: 'installs', t: 'Installs', num: 1, f: x => fN(x.installs) }, { k: 'day', t: 'Detected' }], { name: 'transfers', sort: 'day', empty: 'No transfers yet: they are detected from the second crawl day on.' });
};

P.watch = async () => {
  const r = await api('watchlist');
  view().innerHTML = ph('Watchlist', 'Games and publishers you follow (Follow button on their pages).') + '<div class="card"><div class="ch"><h3>Games</h3></div><div id="wA"></div></div><div class="card" style="margin-top:14px"><div class="ch"><h3>Publishers</h3></div><div class="cb" id="wP"></div></div>';
  table($('#wA'), r.apps, [{ k: 'title', t: 'Game', f: gCell, v: x => x.title }, { k: 'bestRank', t: 'Best rank', num: 1, f: x => x.bestRank ? '#' + x.bestRank : '-' },
    { k: 'installs', t: 'Installs', num: 1, f: x => fN(x.installs) }, { k: 'ipd', t: 'Installs / day', num: 1, f: ipdCell, v: x => x.ipd },
    { k: 'version', t: 'Version', f: x => `${esc(x.version || '')} <span class="dim">${esc(x.updated || '')}</span>` }, { k: 'lifecycle', t: 'Stage', f: x => lifeTag(x.lifecycle) }], { name: 'watch', empty: 'Follow a game from its page.' });
  $('#wP').innerHTML = r.pubs.map(p => `<div style="padding:6px 0"><a href="#/pub/${p.store}/${encodeURIComponent(p.name)}"><b>${esc(p.name)}</b></a> <span class="dim">${p.games} games · newest:</span> ${p.newest.map(g => `<a href="${gLink(p.store, g.app_id)}">${esc(g.title)}</a> <span class="dim">${esc(g.released || '')}</span>`).join(' · ')}</div>`).join('') || '<div class="empty">Follow a publisher from its page.</div>';
};

P.search = async (q = {}) => {
  const r = await api('search', { store: S.store, q: q.q || '' });
  view().innerHTML = ph(`Search: "${esc(q.q || '')}"`, `${r.rows.length} games in the catalog`) + '<div id="sT"></div>';
  table($('#sT'), r.rows, [{ k: 'title', t: 'Game', f: gCell, v: x => x.title }, { k: 'genre', t: 'Genre', f: x => gName(x.genre) }, { k: 'released', t: 'Released' },
    { k: 'installs', t: 'Installs', num: 1, f: x => fN(x.installs) }, { k: 'ipd', t: 'Installs / day', num: 1, f: ipdCell, v: x => x.ipd },
    { k: 'gross', t: 'Top grossing', num: 1, f: x => grossTxt(x), v: x => x.grossBest ? x.grossBest.rank : null }, { k: 'lifecycle', t: 'Stage', f: x => lifeTag(x.lifecycle) }], { name: 'search', sort: 'installs' });
};

P.game = async (q, store, id) => {
  id = decodeURIComponent(id || '');
  const g = await api('game', { store, id });
  if (g.notFound) { view().innerHTML = ph('Game not in the catalog', `"${esc(id)}" has not been seen in any chart, search or publisher list yet.`) + `<div class="card"><div class="empty">Search it from the top bar, or look it up in the store: <a href="https://play.google.com/store/apps/details?id=${encodeURIComponent(id)}" target="_blank" rel="noopener">Google Play ${icon('ext')}</a></div></div>`; return; }
  const lifeStages = ['Dead title', 'Cooling', 'CPI test', 'Steady', 'Scaling', 'Established hit'], li = Math.max(0, lifeStages.indexOf(g.lifecycle));
  const h = g.histogram;
  view().innerHTML = `<div class="ph" style="align-items:center">${appImg(g.icon).replace('<img ', '<img style="width:72px;height:72px;border-radius:16px;background:#eef0f3" ')}
    <div><div class="dim" style="font-size:11.5px;text-transform:uppercase;letter-spacing:.05em">${store === 'play' ? 'Google Play' : 'App Store'} · ${gName(g.genre)}</div><h1>${esc(g.title)}</h1>
    <div style="margin-top:4px;display:flex;gap:8px;align-items:center;flex-wrap:wrap">${g.developer ? `<a href="#/pub/${store}/${encodeURIComponent(g.developer)}"><b>${esc(g.developer)}</b></a>` : ''}${g.hitFactory ? '<span class="tag hf">hit factory</span>' : ''}${lifeTag(g.lifecycle)}<span class="dim">${esc(g.appId)}</span></div></div>
    <span class="sp"></span><button class="btn ${g.followed ? 'ghost' : 'dark'}" id="gF">${icon('star')} ${g.followed ? 'Following' : 'Follow'}</button><button class="btn" id="gB">${icon('sparkle')} Idea brief</button><a class="btn ghost" href="${esc(g.url || '#')}" target="_blank" rel="noopener">Open in store ${icon('ext')}</a></div>
    <div class="grid g2" style="margin-bottom:14px">
      <div class="card"><div class="ch"><h3>Market performance</h3><small>store data</small></div><div class="kpis">
        <div class="kpi"><div class="k">Total installs</div><div class="v">${store === 'play' ? fN(g.installs) : '<span class="dim" style="font-size:15px">not published</span>'}</div><div class="s">${store === 'play' ? 'Google Play counter' : 'the App Store publishes no installs'}</div></div>
        <div class="kpi"><div class="k">Installs / day</div><div class="v">${ipdCell(g)}</div><div class="s">${g.accel != null ? `acceleration ${fD(g.accel, 2)}x` : num(g.ipd) != null ? 'between the last two crawls' : 'Play counter on two crawl days'}</div></div>
        <div class="kpi"><div class="k">Revenue (published)</div><div class="v" style="font-size:15px">${g.publishedRevenue && g.publishedRevenue.game.length ? revLine(g.publishedRevenue.game[0]) : g.publishedRevenue && g.publishedRevenue.company.length ? `<span class="dim">this game: not published</span><div class="s">company: ${revLine(g.publishedRevenue.company[0])}</div>` : '<span class="dim">not published</span>'}</div><div class="s">only what the company itself reports</div></div>
        <div class="kpi"><div class="k">Best top-grossing rank</div><div class="v">${g.grossBest ? '#' + g.grossBest.rank : '-'}</div><div class="s">${g.grossBest ? `${g.grossBest.country.toUpperCase()} · ${g.grossBest.chart.endsWith('/GAME') ? 'all games' : gName(g.grossBest.chart.split('/')[1])}` : 'not in a tracked grossing chart'}</div></div>
        <div class="kpi"><div class="k">Best top-free rank</div><div class="v">${g.freeBest ? '#' + g.freeBest.rank : '-'}</div><div class="s">${g.freeBest ? `${g.freeBest.country.toUpperCase()} · ${g.freeBest.chart.endsWith('/GAME') ? 'all games' : gName(g.freeBest.chart.split('/')[1])}` : 'not in a tracked free chart'}</div></div></div></div>
      <div class="card"><div class="ch"><h3>Player signals</h3><small>this game's own store ratings and reviews</small></div><div class="kpis">
        <div class="kpi"><div class="k">Rating</div><div class="v">${stars(g.rating)}</div><div class="s">${fT(g.ratings)} ratings</div></div>
        <div class="kpi"><div class="k">New ratings / day</div><div class="v">${num(g.ratingsPerDay) == null ? '-' : fN(g.ratingsPerDay)}</div><div class="s">${g.ratingsPerDayKind === 'daily' ? 'between the last two crawls' : 'needs 2 crawl days'}</div></div>
        <div class="kpi"><div class="k">5 stars / 1 star</div><div class="v">${g.starsPct ? `${g.starsPct[5]}% <span class="dim" style="font-size:14px">/ ${g.starsPct[1]}%</span>` : '-'}</div><div class="s">share of all ratings</div></div>
        <div class="kpi"><div class="k">Newest reviews</div><div class="v">${g.reviews ? `${fD(g.reviews.avg, 2)} <span class="dim" style="font-size:14px">avg</span>` : '-'}</div><div class="s">${g.reviews ? `${g.reviews.negPct}% negative · ${g.reviews.n} reviews` : 'not read yet'}</div></div></div></div></div>
    <div class="card" style="margin-bottom:14px"><div class="ch"><h3>Lifecycle</h3><small>${esc(g.version ? 'version ' + g.version + ' · updated ' + (g.updated || '?') : '')} · released ${esc(g.released || '?')}</small></div><div class="cb">
      <div class="life"><div class="pt" style="left:${(li + .5) / lifeStages.length * 100}%"></div><div class="pl" style="left:${(li + .5) / lifeStages.length * 100}%">${esc(g.lifecycle)}</div></div>
      <div class="lifel">${lifeStages.map(s => `<span style="width:${100 / lifeStages.length}%;text-align:center;${s === g.lifecycle ? 'color:var(--text);font-weight:600' : ''}">${s}</span>`).join('')}</div></div></div>
    <div class="grid g13">
      <div class="card" style="align-self:start"><div class="ch"><h3>App details</h3></div><div class="cb dl">
        <div><span>Category</span><b>${gName(g.genre)}</b></div><div><span>Released</span><b>${esc(g.released || '?')}</b> <small class="dim">${ageTxt(days(g.released))}</small></div>
        <div><span>Last updated</span><b>${esc(g.updated || '?')}</b></div><div><span>Version</span><b>${esc(g.version || '-')}</b></div>
        <div><span>Stars split</span><b style="font-weight:400">${h ? [5, 4, 3, 2, 1].map(k => `${k}: ${fT(h[k])}${g.starsPct ? ` (${g.starsPct[k]}%)` : ''}`).join('<br>') : '-'}</b></div>
        <div><span>First seen by StoreLens</span><b>${esc(g.firstSeen || '-')}</b></div>
        <div><span>In-app purchases</span><b>${esc(g.iapRange || (g.iap ? 'yes' : 'none'))}</b></div><div><span>Ads</span><b>${g.ads ? 'yes' : 'no'}</b></div>
        <div><span>Content rating</span><b>${esc(g.contentRating || '-')}</b></div><div><span>Days since update</span><b>${g.sinceUpdate ?? '-'}</b></div>
        ${g.whatsNew ? `<div><span>What's new</span><b style="font-weight:400">${esc(g.whatsNew.slice(0, 400))}</b></div>` : ''}</div></div>
      <div class="grid">
        <div class="card"><div class="ch"><h3>Performance</h3><span class="sp"></span>${seg('gP', [['inst', store === 'play' ? 'Installs' : 'Ratings'], ['rank', 'Best chart rank']], 'inst')}</div><div class="cb" id="gChart"></div></div>
        <div class="card"><div class="ch"><h3>Charts today</h3><small>${g.charts.length} chart positions</small></div><div id="gCh"></div></div>
        <div class="card"><div class="ch"><h3>Newest reviews</h3><small>${g.reviews ? `${g.reviews.n} reviews, ${esc(g.reviews.from)} to ${esc(g.reviews.to)}` : 'this game\'s own reviews from the store'}</small><span class="sp"></span><button class="btn ghost small" id="gR">${g.reviews ? 'Refresh' : 'Read newest reviews'}</button></div><div class="cb" id="gRv">${reviewsBlock(g.reviews)}</div></div>
        <div class="card"><div class="ch"><h3>User acquisition cost (CPI)</h3><small>${g.cpi.genre ? `published quarterly benchmark for ${esc(gName(g.genre))}, not live` : `no published benchmark for ${esc(gName(g.genre))}`}</small><span class="sp"></span><a href="#/cpi">All CPI benchmarks</a></div><div id="gCpi"></div></div>
        <div class="card"><div class="ch"><h3>About</h3></div><div class="cb"><p style="margin:0 0 8px"><b>${esc(g.summary || '')}</b></p><p class="dim" style="white-space:pre-wrap;margin:0">${esc(g.description || '')}</p></div></div>
        <div class="card"><div class="ch"><h3>More from ${esc(g.developer || 'this publisher')}</h3></div><div class="cb" style="display:flex;gap:10px;flex-wrap:wrap">${g.devGames.map(x => `<a href="${gLink(store, x.app_id)}" title="${esc(x.title)}" style="width:76px;text-align:center;font-size:11px;color:var(--text)">${appImg(x.icon).replace('<img ', '<img style="width:48px;height:48px;border-radius:11px;background:#eef0f3" ')}<br>${esc((x.title || '').slice(0, 18))}</a>`).join('') || '<span class="dim">none in the catalog yet</span>'}</div></div>
      </div></div>`;
  const marks = g.changes.map(c => ({ x: c.day, label: c.kind === 'version' ? c.text.split('-> ')[1] || 'update' : 'listing' }));
  const drawC = k => { $('#gChart').innerHTML = k === 'inst' ? lineChart([{ name: store === 'play' ? 'installs' : 'ratings', pts: g.history.map(x => ({ x: x.day, y: x.installs })) }], { markers: marks, zero: false })
    : lineChart([{ name: 'best rank', pts: g.rankHist.map(x => ({ x: x.day, y: x.rank })) }], { invert: true, zero: false, fmt: v => '#' + Math.round(v) }); bindCharts($('#gChart')); };
  onSeg('gP', drawC); drawC('inst');
  table($('#gCh'), g.charts, [{ k: 'country', t: 'Country', f: x => x.country.toUpperCase() }, { k: 'chart', t: 'Chart', f: x => `${x.chart.startsWith('GROSSING') ? 'Top grossing' : 'Top free'} · ${gName(x.chart.split('/')[1])}` }, { k: 'rank', t: 'Rank', num: 1, f: x => '#' + x.rank }],
    { name: 'game_charts', sort: 'rank', dir: 1, page: 20, empty: 'Not in a tracked chart today.' });
  cpiTable($('#gCpi'), g.cpi, g.charts.map(c => c.country));
  $('#gR').onclick = async () => { $('#gR').disabled = true; $('#gRv').innerHTML = '<div class="prog"><i style="width:40%"></i></div>'; const { job: jid } = await post('gamereviews', { store, id, country: (g.freeBest || {}).country || 'us' }); await job(jid); route(); };
  $('#gF').onclick = async () => { await post('follow', { kind: 'app', store, id, off: g.followed }); route(); };
  $('#gB').onclick = () => ideaBrief({ genre: g.genre || 'GAME_PUZZLE', id, country: S.country });
};


/** SL-04: calculated per-game metrics. Every number is tagged and shows its inputs; published inputs keep their source. */
const calcTag = (t = 'calculated', title = '') => `<span class="tag calc" title="${esc(title)}">${t}</span>`;
function calcCard(g) {
  const c = g.calc;
  if (!c) return '';
  const cpi = c.cpi, r = c.retention;
  const cpiLines = cpi.used.map(u => `${u.country.toUpperCase()} $${u.cpi.toFixed(2)} x ${u.share}% (#${u.rank}) <span class="dim">${esc(u.source)}</span>`).join('<br>');
  return `<div class="card" style="margin-bottom:14px"><div class="ch"><h3>Calculated from real inputs</h3><small>like StoreSignal's modelled figures, but every input is shown</small></div><div class="kpis">
    <div class="kpi"><div class="k">CPI, blended ${calcTag('calculated', 'genre CPI per country (our campaigns first, else the newest published benchmark) weighted by 1 / best chart rank in that country')}</div>
      <div class="v">${cpi.cpi != null ? '$' + cpi.cpi.toFixed(2) : '-'}</div><div class="s">${cpi.cpi != null ? `${cpi.used.length} countries${cpi.missing.length ? ', no input for ' + cpi.missing.map(x => x.toUpperCase()).join(' ') : ''}` : 'no CPI input for this genre in its countries'}</div></div>
    <div class="kpi"><div class="k">D1 / D7 ${calcTag('published', r ? r.source : '')}</div><div class="v">${r ? `${r.d1}% <span class="dim" style="font-size:14px">/ ${r.d7}%</span>` : '-'}</div><div class="s">${r ? `${esc(gName(g.genre))}, ${r.country.toUpperCase()}, ${c.platform === 'android' ? 'Android' : 'iOS'} (genre, not this game)` : 'no published retention for this genre'}</div></div>
    <div class="kpi"><div class="k">D30 ${calcTag('calculated', r ? r.method : '')}</div><div class="v">${r && r.d30 != null ? r.d30 + '%' : '-'}</div><div class="s">${r ? 'power curve through D1 and D7' : ''}</div></div>
    <div class="kpi"><div class="k">DAU ${calcTag('calculated', r ? r.method : '')}</div><div class="v">${c.dau != null ? fN(c.dau) : '-'}</div><div class="s">${c.dau != null ? `${esc(c.dauBasis)} x retention, 90 days` : (g.store === 'apple' ? 'the App Store publishes no installs' : 'needs installs + a retention curve')}</div></div>
    <div class="kpi"><div class="k">Payers ${calcTag('published', r ? r.source : '')}</div><div class="v" style="font-size:16px">${c.payersPct ? c.payersPct.map(p => `${p.pct}%${p.sub ? ' <span class="dim" style="font-size:11px">' + esc(p.sub) + '</span>' : ''}`).join(' · ') : '-'}</div><div class="s">genre, same country</div></div></div>
    ${cpi.used.length ? `<div class="cb" style="border-top:1px solid var(--line2);font-size:12.5px"><b>CPI inputs</b><br>${cpiLines}</div>` : ''}</div>`;
}

function reviewsBlock(r) {
  if (!r) return '<div class="empty">Press "Read newest reviews" to load this game\'s own newest reviews from the store (1 store request).</div>';
  return `<div class="chips" style="margin-bottom:10px">${r.themes.slice(0, 8).map(t => `<span class="tag ${t.neg > t.n / 2 ? 'bad' : ''}">${esc(t.theme)} ${t.n}${t.neg ? ` (${t.neg} neg)` : ''}</span>`).join('')}</div>` +
    r.latest.map(x => `<div class="rv" style="padding:8px 0"><div class="m"><span class="stars">${Array.from({ length: x.score }, () => icon('star')).join('')}</span> ${esc(x.date)} · v${esc(x.version || '')}</div>${esc((x.text || '').slice(0, 300))}</div>`).join('');
}
/** CPI benchmark table for one genre: countries as rows, Android / iOS columns, each value with its source; our own measured CPIs below */
function cpiTable(el, c, highlight = []) {
  if (!c.genre) { el.innerHTML = `<div class="cb"><b>Live (Meta forecast)</b>: ${c.live.rows.length ? c.live.rows.map(x => `${x.country.toUpperCase()} ${x.cpi != null ? '<b>$' + x.cpi.toFixed(2) + '</b>' : esc(x.status)}`).join(' · ') : esc(c.live.status)}</div><div class="empty">No published CPI snapshot exists for ${esc(gName(c.playGenre))} (the published source covers 7 of 17 genres).</div>`; return; }
  const by = new Map(); for (const r of c.rows) { if (!by.has(r.country)) by.set(r.country, {}); by.get(r.country)[r.platform] = r.cpi; }
  const rows = [...by].map(([cc, v]) => ({ country: cc, android: v.android ?? null, ios: v.ios ?? null, here: highlight.includes(cc) }));
  const src = c.sources.appsflyer_q3_2026;
  table(el, rows, [{ k: 'country', t: 'Country', f: x => `<b>${x.country.toUpperCase()}</b>${x.here ? ' <span class="tag acc">charts here</span>' : ''}` },
    { k: 'android', t: 'Android CPI', num: 1, f: x => x.android == null ? '<span class="dim">-</span>' : '$' + x.android.toFixed(2) }, { k: 'ios', t: 'iOS CPI', num: 1, f: x => x.ios == null ? '<span class="dim">-</span>' : '$' + x.ios.toFixed(2) }],
    { name: 'cpi_' + c.genre, sort: 'android', page: 30, tools: `<span class="dim">Source: <a href="${esc(src.url)}" target="_blank" rel="noopener">${esc(src.name)}</a> · ${esc(src.period)} · published ${esc(src.published)}. A market benchmark for the genre, not this game's own CPI.</span>`,
      rowClass: x => x.here ? 'ours' : '' });
  el.insertAdjacentHTML('afterbegin', `<div class="cb" style="border-bottom:1px solid var(--line2)"><b>Live (Meta forecast)</b>: ${c.live.rows.length ? c.live.rows.map(x => `${x.country.toUpperCase()} ${x.cpi != null ? '<b>$' + x.cpi.toFixed(2) + '</b>' : '<span class="dim">' + esc(x.status) + '</span>'}`).join(' · ') + ` <span class="dim">(${esc(c.live.day)}, $${c.live.budgetUsd}/day, Android)</span>` : `<span class="dim">${esc(c.live.status)}</span>`}</div>`);
  if (c.subgenres && c.subgenres.length) el.insertAdjacentHTML('beforeend', `<div class="cb"><b>Sub-genre ${esc(c.subgenres[0].genre)}</b> (part of ${esc(gName(c.playGenre))}): ${[...new Set(c.subgenres.map(x => x.country))].map(cc => { const a = c.subgenres.find(x => x.country === cc && x.platform === 'android'), i = c.subgenres.find(x => x.country === cc && x.platform === 'ios'); return `${cc.toUpperCase()} ${a ? '$' + a.cpi.toFixed(2) : '-'}${i ? ' / iOS $' + i.cpi.toFixed(2) : ''}`; }).join(' · ')}</div>`);
  if (c.studio.length) el.insertAdjacentHTML('beforeend', `<div class="cb"><b>Our own measured CPIs (${esc(c.genre)})</b><br>${c.studio.map(s => `${esc(s.game)} · ${s.country.toUpperCase()} ${s.platform} <b>$${s.cpi.toFixed(2)}</b> <span class="dim">(${esc(c.sources[s.source].name)}, ${esc(c.sources[s.source].period)})</span>`).join('<br>')}</div>`);
}

P.cpi = async () => {
  const r = await api('cpi');
  const src = r.sources.appsflyer_q3_2026, st = { genre: 'GAME_PUZZLE', platform: 'android' };
  const covered = r.coverage.filter(c => c.countries), missing = r.coverage.filter(c => !c.countries);
  view().innerHTML = ph('CPI', `What an install costs to buy. Genre and game type are separate: a genre is what the game is (Puzzle, Racing...), a game type is the business model (hyper-casual, hybrid-casual, casual F2P, midcore).`) +
    `<div class="card" style="margin-bottom:14px"><div class="kpis">
      <div class="kpi"><div class="k">Live CPI (Meta forecast)</div><div class="v" style="font-size:16px">${esc(r.live.status)}</div><div class="s">${r.live.connected ? `at $${r.live.budgetUsd}/day, Android` : 'setup: README "Live CPI"'}</div></div>
      <div class="kpi"><div class="k">Genres with a published benchmark</div><div class="v">${covered.length} <span class="dim" style="font-size:15px">of ${r.coverage.length}</span></div><div class="s">${esc(src.name)}, ${esc(src.period)}</div></div>
      <div class="kpi"><div class="k">Genres with no data</div><div class="v">${missing.length}</div><div class="s">${esc(missing.map(m => gName(m.playGenre)).join(', '))}</div></div>
      <div class="kpi"><div class="k">Our measured CPIs</div><div class="v">${r.studio.length}</div><div class="s">studio UA tests</div></div></div></div>
    <div class="note">Live = Meta's own install forecast for that genre audience and country, read daily (no money spent). Snapshot = the published quarterly table (${esc(src.period)}, published ${esc(src.published)}), kept for comparison.</div>
    <div class="bar"><span class="lbl">Genre</span>${seg('cG', r.playGenres.map(g => [g, gName(g)]), st.genre)}<span class="lbl">Platform</span>${seg('cPl', [['android', 'Android'], ['ios', 'iOS']], st.platform)}</div>
    <div class="grid g2"><div id="cT"></div><div><div class="card" style="margin-bottom:14px"><div class="ch"><h3>All genres in <span id="cCc">US</span></h3><span class="sp"></span>${countrySel('cCs', 'us')}</div><div id="cG2"></div></div>
    <div class="card" style="margin-bottom:14px"><div class="ch"><h3>By game type</h3><small>business model, not a genre</small></div><div id="cTy"></div></div>
    <div class="card"><div class="ch"><h3>Our own measured CPIs</h3><small>studio UA tests</small></div><div id="cS"></div></div></div></div>
    <div class="card" style="margin-top:14px"><div class="ch"><h3>Other published CPI</h3><small>other reports with other scopes (worldwide, all platforms combined, sub-genres, country tiers): shown as published, never mixed into the table above</small></div><div id="cO"></div></div>`;
  const drawT = () => {
    const snapRows = r.benchmarks.filter(b => b.axis === 'genre' && b.playGenre === st.genre && b.platform === st.platform);
    const liveRows = r.live.rows.filter(x => x.genre === st.genre && x.platform === st.platform);
    const ccs = [...new Set([...snapRows.map(x => x.country), ...liveRows.map(x => x.country)])];
    const rows = ccs.map(cc => ({ country: cc, cpi: (snapRows.find(x => x.country === cc) || {}).cpi ?? null, live: liveRows.find(x => x.country === cc) || null }));
    const mx = Math.max(...rows.map(x => Math.max(x.cpi || 0, (x.live && x.live.cpi) || 0)), 1);
    const bar = (v, c) => v == null ? '<span class="dim">no data</span>' : `<span class="mbar"><i style="width:110px"><b style="width:${100 * v / mx}%;background:${c}"></b></i>$${v.toFixed(2)}</span>`;
    table($('#cT'), rows, [{ k: 'country', t: 'Country', f: x => `<b>${x.country.toUpperCase()}</b>` },
      { k: 'live', t: `Live (Meta ${r.live.day || '-'})`, num: 1, f: x => x.live ? (x.live.cpi != null ? bar(x.live.cpi, 'var(--good)') : `<span class="dim">${esc(x.live.status)}</span>`) : `<span class="dim">${r.live.day ? '-' : 'not connected'}</span>`, v: x => x.live && x.live.cpi },
      { k: 'cpi', t: `Snapshot (${src.period})`, num: 1, f: x => bar(x.cpi, 'var(--acc)') }],
      { name: `cpi_${st.genre}_${st.platform}`, sort: r.live.day ? 'live' : 'cpi', page: 50, empty: `No ${st.platform === 'ios' ? 'iOS' : 'Android'} CPI for ${gName(st.genre)} yet: no published value${r.live.day ? ' and no Meta forecast' : ', and live CPI is not connected'}.`, tools: `<span class="dim">Live = Meta delivery estimate at $${r.live.budgetUsd}/day · Snapshot = ${esc(src.name)} · USD</span>` });
  };
  const drawG = () => {
    const cc = $('#cCs').value; $('#cCc').textContent = cc.toUpperCase();
    const val = (g, p) => (r.benchmarks.find(b => b.axis === 'genre' && b.playGenre === g && b.country === cc && b.platform === p) || {}).cpi ?? null;
    table($('#cG2'), r.playGenres.map(g => ({ genre: g, android: val(g, 'android'), ios: val(g, 'ios') })), [{ k: 'genre', t: 'Genre', f: x => gName(x.genre) }, { k: 'android', t: 'Android', num: 1, f: x => x.android == null ? '<span class="dim">no data</span>' : '$' + x.android.toFixed(2) }, { k: 'ios', t: 'iOS', num: 1, f: x => x.ios == null ? '<span class="dim">no data</span>' : '$' + x.ios.toFixed(2) }], { name: 'cpi_country_' + cc, sort: 'android', page: 20 });
    const ty = r.benchmarks.filter(b => b.axis === 'type' && b.country === cc), types = r.gameTypes.map(t => ({ type: t, android: (ty.find(b => b.gameType === t && b.platform === 'android') || {}).cpi ?? null, ios: (ty.find(b => b.gameType === t && b.platform === 'ios') || {}).cpi ?? null }));
    table($('#cTy'), types, [{ k: 'type', t: 'Game type' }, { k: 'android', t: 'Android', num: 1, f: x => x.android == null ? '<span class="dim">no data</span>' : '$' + x.android.toFixed(2) }, { k: 'ios', t: 'iOS', num: 1, f: x => x.ios == null ? '<span class="dim">no data</span>' : '$' + x.ios.toFixed(2) }], { name: 'cpi_types_' + cc });
  };
  // SL-06: Adjust 2025 + Singular Q1 2026, each value with its source, period, scope and the sentence it was read from
  const plat = { android: 'Android', ios: 'iOS', all: 'all platforms' };
  table($('#cO'), (r.others || []).map(o => ({ ...o, src: r.sources[o.source] })), [{ k: 'genre', t: 'Genre' }, { k: 'country', t: 'Where', f: x => x.country === 'ww' ? 'Worldwide' : x.country.length <= 2 ? x.country.toUpperCase() : esc(x.country) },
    { k: 'platform', t: 'Platform', f: x => plat[x.platform] || x.platform }, { k: 'cpi', t: 'CPI', num: 1, f: x => '$' + (x.cpi < 1 ? x.cpi.toFixed(3).replace(/0$/, '') : x.cpi.toFixed(2)) },
    { k: 'src', t: 'Source', f: x => `<a href="${esc(x.src.url)}" target="_blank" rel="noopener" title="&quot;${esc(x.quote)}&quot;">${esc(x.src.name)}</a> <span class="dim">${esc(x.src.period)} · ${esc(x.scope)}</span>`, v: x => x.src.name }],
    { name: 'cpi_others', sort: 'src', page: 30 });
  table($('#cS'), r.studio.map(s => ({ ...s, src: r.sources[s.source] })), [{ k: 'game', t: 'Game' }, { k: 'country', t: 'Country', f: x => x.country.toUpperCase() }, { k: 'platform', t: 'Platform' },
    { k: 'cpi', t: 'CPI', num: 1, f: x => '$' + x.cpi.toFixed(2) }, { k: 'src', t: 'Test', f: x => `<span class="dim">${esc(x.src.name)} · ${esc(x.src.period)}</span>`, v: x => x.src.name }], { name: 'cpi_studio' });
  onSeg('cG', v => { st.genre = v; drawT(); }); onSeg('cPl', v => { st.platform = v; drawT(); }); $('#cCs').onchange = drawG;
  drawT(); drawG();
};

P.pub = async (q, store, name) => {
  name = decodeURIComponent(name || '');
  const p = await api('publisher', { store, name });
  const tot = p.games.reduce((s, x) => s + (x.installs || 0), 0), gr = p.games.filter(x => x.grossBest), bestG = gr.length ? Math.min(...gr.map(x => x.grossBest.rank)) : null, ipd = p.games.reduce((s, x) => s + Math.max(0, x.ipd ?? 0), 0);
  view().innerHTML = ph(esc(name), `Publisher · ${p.games.length} games in the catalog`, `<button class="btn ${p.followed ? 'ghost' : 'dark'}" id="pF">${icon('star')} ${p.followed ? 'Following' : 'Follow'}</button><button class="btn ghost" id="pCr">Read all its games from the store</button>`) +
    `<div id="pPr"></div><div class="card" style="margin-bottom:14px"><div class="kpis"><div class="kpi"><div class="k">Games</div><div class="v">${p.games.length}</div></div><div class="kpi"><div class="k">Installs</div><div class="v">${fN(tot)}</div></div>
    <div class="kpi"><div class="k">Installs / day</div><div class="v">${fN(ipd)}</div></div><div class="kpi"><div class="k">Games in a grossing chart</div><div class="v">${gr.length}</div><div class="s">best grossing rank ${bestG ? '#' + bestG : '-'}</div></div>
    <div class="kpi"><div class="k">Games 10M+</div><div class="v">${p.games.filter(x => (x.installs || 0) >= 1e7).length}</div></div></div></div><div id="pG"></div>`;
  table($('#pG'), p.games, [{ k: 'title', t: 'Game', f: gCell, v: x => x.title }, { k: 'genre', t: 'Genre', f: x => gName(x.genre) }, { k: 'released', t: 'Released' },
    { k: 'installs', t: 'Installs', num: 1, f: x => fN(x.installs) }, { k: 'ipd', t: 'Installs / day', num: 1, f: ipdCell, v: x => x.ipd },
    { k: 'gross', t: 'Top grossing', num: 1, f: x => grossTxt(x), v: x => x.grossBest ? x.grossBest.rank : null }, { k: 'bestRank', t: 'Best rank', num: 1, f: x => x.bestRank ? '#' + x.bestRank : '-' },
    { k: 'lifecycle', t: 'Stage', f: x => lifeTag(x.lifecycle) }], { name: 'publisher', sort: 'installs' });
  $('#pF').onclick = async () => { await post('follow', { kind: 'publisher', store, id: name, off: p.followed }); route(); };
  $('#pCr').onclick = async () => { $('#pCr').disabled = true; const { job: id } = await post('crawlpublisher', { name }); await job(id, j => $('#pPr').innerHTML = `<div class="note">${esc(j.error || j.progress)}</div>`); route(); };
};

// ---------- keywords (any keyword: research) ----------
P.kw = async (q, store, cc, term) => {
  store = store || S.store; cc = cc || S.country; term = term ? decodeURIComponent(term) : '';
  view().innerHTML = ph('Keyword lookup', 'Any keyword, for research or for our games: popularity (how early the store suggests it), difficulty (how big the apps that rank are), opportunity, every app that ranks with its installs and growth, and related searches.') +
    `<div class="bar"><input type="search" id="kT" value="${esc(term)}" placeholder="keyword, e.g. idle train tycoon" style="flex:1;min-width:260px;height:38px;font-size:14px">
    ${seg('kS', [['play', 'Google Play'], ['apple', 'App Store']], store)}<select id="kC">${allCountries().map(c => `<option value="${c}" ${c === cc ? 'selected' : ''}>${c.toUpperCase()}</option>`).join('')}</select><button class="btn" id="kGo">${icon('explorer')} Look up</button></div><div id="kR"></div>`;
  let st = store;
  onSeg('kS', v => { st = v; });
  $('#kGo').onclick = () => { const t = $('#kT').value.trim(); if (t) location.hash = `#/kw/${st}/${$('#kC').value}/${encodeURIComponent(t)}`; };
  $('#kT').onkeydown = e => { if (e.key === 'Enter') $('#kGo').click(); };
  if (!term) { $('#kR').innerHTML = '<div class="card"><div class="empty">Type a keyword. A lookup costs about 10-25 store requests (search, autocomplete walk, top apps).</div></div>'; return; }
  $('#kR').innerHTML = '<div class="card"><div class="cb"><div class="prog"><i style="width:10%"></i></div><span class="dim" id="kP">starting</span></div></div>';
  const { job: id } = await post('kwlookup', { term, store, country: cc });
  let n = 10; const j = await job(id, x => { const p = $('#kP'); if (p) { p.textContent = x.progress; n = Math.min(95, n + 12); $('.prog i').style.width = n + '%'; } });
  if (j.error) { $('#kR').innerHTML = `<div class="note">${esc(j.error)}</div>`; return; }
  const r = j.result;
  $('#kR').innerHTML = `<div class="card" style="margin-bottom:14px"><div class="kpis">
      <div class="kpi"><div class="k">Store autocomplete</div><div class="v" style="font-size:20px">${sugTxt(r.sig)}</div><div class="s">${r.sig && r.sig.suggestPrefix != null ? 'the store offers it while typing' : 'players have to type it in full'}</div></div>
      <div class="kpi"><div class="k">Top 10 with it in the title</div><div class="v">${r.sig ? r.sig.titleMatches : '-'}</div><div class="s">of the first ${r.sig ? r.sig.topN : 10} results</div></div>
      <div class="kpi"><div class="k">Top results: median installs</div><div class="v">${r.sig && r.sig.topMedianInstalls != null ? fN(r.sig.topMedianInstalls) : '-'}</div><div class="s">${r.store === 'play' ? 'Google Play counter' + (r.sig && r.sig.top10M ? `, ${r.sig.top10M} with 10M+` : '') : 'the App Store publishes no installs'}</div></div>
      <div class="kpi"><div class="k">Apps ranking</div><div class="v">${r.results.length}</div><div class="s">${r.store === 'play' ? 'Play shows 30' : 'App Store top 200'}</div></div>
      <div class="kpi"><div class="k">Track it</div><div class="v" style="font-size:14px">${r.tracked ? '<span class="tag good">tracked</span>' : `<select id="kFor"><option value="">research (no game)</option>${CFG.apps.map(a => `<option>${esc(a.name)}</option>`).join('')}</select> <button class="btn small" id="kTr">${icon('plus')} Track</button>`}</div><div class="s">daily rank history</div></div></div></div>
    <div class="card" style="margin-bottom:14px"><div class="ch"><h3>Related searches</h3><small>store autocomplete</small></div><div class="cb chips">${r.related.map(t => `<a href="#/kw/${r.store}/${r.country}/${encodeURIComponent(t)}">${esc(t)}</a>`).join('') || '<span class="dim">none</span>'}</div></div>
    <div class="card"><div class="ch"><h3>Who ranks for "${esc(r.term)}"</h3><small>${r.store === 'play' ? 'Google Play' : 'App Store'} ${r.country.toUpperCase()}</small></div><div id="kS2"></div></div>`;
  table($('#kS2'), r.results.map(x => ({ ...x, store: r.store })), [{ k: 'rank', t: '#', num: 1 }, { k: 'title', t: 'Game', f: gCell, v: x => x.title },
    { k: 'installs', t: 'Installs', num: 1, f: x => fN(x.installs) }, { k: 'ipd', t: 'Installs / day', num: 1, f: ipdCell, v: x => x.ipd },
    { k: 'gross', t: 'Top grossing', num: 1, f: x => grossTxt(x), v: x => x.grossBest ? x.grossBest.rank : null }, { k: 'ratings', t: 'Ratings', num: 1, f: x => fN(x.ratings) },
    { k: 'released', t: 'Released', f: x => esc(x.released || '') }, { k: 'lifecycle', t: 'Stage', f: x => lifeTag(x.lifecycle) }],
    { name: 'kw_' + r.term, sort: 'rank', dir: 1, page: 200, rowClass: x => CFG.apps.some(a => a.play === x.appId || a.apple === x.appId) ? 'ours' : '' });
  const tr = $('#kTr'); if (tr) tr.onclick = async () => { await post('keyword', { store: r.store, country: r.country, term: r.term, app: $('#kFor').value || null }); toast('Tracked: its rank history starts with the next ASO collection.'); tr.outerHTML = '<span class="tag good">tracked</span>'; };
};

P.kwx = async () => {
  view().innerHTML = ph('Keyword explorer', 'Expand a seed through the store autocomplete (seed, seed + a..z) and score every phrase live. About 5-8 store requests per scored phrase.') +
    `<div class="bar"><input type="search" id="xS" placeholder="seed, e.g. merge" style="flex:1;min-width:240px;height:38px;font-size:14px">${seg('xSt', [['play', 'Google Play'], ['apple', 'App Store']], S.store)}
    <select id="xC">${allCountries().map(c => `<option value="${c}" ${c === S.country ? 'selected' : ''}>${c.toUpperCase()}</option>`).join('')}</select><label class="chk"><input type="checkbox" id="xD"> deep (a..z)</label>
    <label class="chk">score <input type="number" id="xM" value="15" min="3" max="40" style="width:60px"></label><button class="btn" id="xGo">${icon('sparkle')} Explore</button></div><div id="xP"></div><div id="xT"></div>`;
  let st = S.store; onSeg('xSt', v => { st = v; });
  const draw = R => table($('#xT'), R.rows, [
    { k: 'term', t: 'Keyword', f: x => `<a href="#/kw/${st}/${$('#xC').value}/${encodeURIComponent(x.term)}"><b>${esc(x.term)}</b></a>${x.error ? ` <span class="down">${esc(x.error)}</span>` : ''}` },
    ...kwSigCols(), { k: 'results', t: 'Results', num: 1 },
    { k: 'top3', t: 'Top 3', f: x => `<div style="display:flex;gap:4px">${(x.top3 || []).map(t => `<span title="${esc(t.title)}">${appImg(t.icon, 'ic')}</span>`).join('')}</div>`, v: x => (x.top3 || []).map(t => t.title).join(' | ') },
    { k: 'tr', t: '', f: x => x.tracked ? '<span class="tag good">tracked</span>' : `<button class="btn ghost small trk" data-t="${esc(x.term)}">${icon('plus')} Track</button>`, v: x => x.tracked ? 1 : 0 },
  ], { name: 'explorer', sort: 'sugg', after: el => $$('.trk', el).forEach(b => b.onclick = async () => { await post('keyword', { store: st, country: $('#xC').value, term: b.dataset.t, app: null }); b.outerHTML = '<span class="tag good">tracked</span>'; }) });
  $('#xGo').onclick = async () => {
    const seed = $('#xS').value.trim(); if (!seed) return; $('#xGo').disabled = true;
    const { job: id } = await post('explore', { seed, store: st, country: $('#xC').value, deep: $('#xD').checked, max: $('#xM').value });
    const j = await job(id, x => { $('#xP').innerHTML = `<div class="card" style="margin-bottom:12px"><div class="cb"><div class="prog"><i style="width:${x && x.result ? Math.min(100, 100 * x.result.rows.length / +$('#xM').value) : 4}%"></i></div><span class="dim">${esc(x && x.progress)}</span></div></div>`; if (x && x.result) draw(x.result); });
    $('#xGo').disabled = false; if (j.error) $('#xP').innerHTML = `<div class="note">${esc(j.error)}</div>`;
  };
  $('#xS').onkeydown = e => { if (e.key === 'Enter') $('#xGo').click(); };
};

P.kwt = async () => {
  const r = await api('kwtracked');
  view().innerHTML = ph('Tracked keywords', 'Every keyword StoreLens measures daily: research keywords and the keywords of our games. Ranks and scores update with the ASO collection.') + '<div id="tT"></div>';
  table($('#tT'), r, [{ k: 'term', t: 'Keyword', f: x => `<a href="#/kw/${x.store}/${x.country}/${encodeURIComponent(x.term)}"><b>${esc(x.term)}</b></a>` }, { k: 'store', t: 'Store', f: x => x.store === 'play' ? 'Google Play' : 'App Store' },
    { k: 'country', t: 'Country', f: x => x.country.toUpperCase() }, { k: 'game', t: 'For', f: x => x.game ? `<span class="tag acc">${esc(x.game)}</span>` : '<span class="tag">research</span>' },
    { k: 'ourRank', t: 'Our rank', num: 1, f: x => x.ourRank == null ? '-' : x.ourRank ? `<b>#${x.ourRank}</b>` : '<span class="dim">&gt;30</span>', v: x => x.ourRank == null ? null : x.ourRank || 99 },
    ...kwSigCols(),
    { k: 'leader', t: 'Ranked #1', f: x => x.leader ? `<a href="${gLink(x.store, x.leader.appId)}">${esc(x.leader.title)}</a>` : '-', v: x => x.leader && x.leader.title }, { k: 'day', t: 'Updated' }],
    { name: 'tracked_keywords', sort: 'sugg' });
};

// ---------- our games (SL-01) ----------
P.portfolio = async () => {
  const [o, al] = await Promise.all([api('overview'), api('alerts')]);
  view().innerHTML = ph('Our games', 'Every live game of the studio: Google Play installs (Play counter), installs per day, rating, keyword ranks and alerts.', `<button class="btn ghost" id="cA">${icon('download')} Collect ASO now</button>`) +
    `<div class="grid g3">${o.flatMap(a => a.stores.map(s => `<div class="card"><div class="ch">${appImg(s.icon, 'ic')}<div><h3><a href="${gLink(s.store, s.id)}" style="color:inherit">${esc(s.title)}</a></h3><small>${esc(a.name)} · ${s.store === 'play' ? 'Google Play' : 'App Store'}</small></div></div>
      <div class="kpis" style="grid-template-columns:1fr 1fr"><div class="kpi"><div class="k">Installs</div><div class="v">${fN(s.last && s.last.installs_max)}</div><div class="s">${num(s.perDay) == null ? 'per day from the 2nd day' : fD(s.perDay, 0) + ' / day'}</div></div>
      <div class="kpi"><div class="k">Rating</div><div class="v">${stars(s.last && s.last.score)}</div><div class="s">${fT(s.last && s.last.ratings)} ratings</div></div></div>
      <div class="cb" style="border-top:1px solid var(--line2)"><div class="kv"><span>Keywords ranked</span><b>${s.ranked} of ${s.keywords} (top 10: ${s.top10})</b><span>Best rank</span><b>${s.best ? `#${s.best.rank} "${esc(s.best.term)}" ${s.best.country.toUpperCase()}` : '<span class="dim">none in top 30</span>'}</b>
      <span>Version</span><b>${esc(s.last && s.last.version || '-')}</b></div>${lineChart([{ name: 'installs', pts: (s.history || []).map(h => ({ x: h.day, y: h.installs })) }], { zero: false })}</div></div>`)).join('')}</div>
    <div class="card" style="margin-top:14px"><div class="ch"><h3>Alerts</h3><small>${esc(al.days && al.days.length > 1 ? `${al.days[1]} -> ${al.days[0]}` : '')}</small></div><div id="pA"></div></div>`;
  bindCharts(view());
  if (al.note) $('#pA').innerHTML = `<div class="empty">${esc(al.note)}</div>`;
  else table($('#pA'), al.rows, [{ k: 'app', t: 'Game' }, { k: 'kind', t: 'What', f: x => `<span class="tag ${x.level === 'good' ? 'good' : x.level === 'bad' ? 'bad' : ''}">${esc(x.kind)}</span>` }, { k: 'text', t: 'Detail' }], { name: 'alerts', empty: 'No changes.' });
  $('#cA').onclick = async () => { const r = await post('collect', {}); toast(r.ok ? 'ASO collection started (about 25 minutes).' : r.error); };
};

P.aso = async () => {
  const a = appCfg();
  view().innerHTML = ph(`Keyword ranks: ${esc(S.game)}`, 'Where our game ranks for each tracked keyword, with the 7-day change, popularity, difficulty and opportunity.', gameSel()) + '<div id="aT"><div class="skel"></div></div>';
  bindGameSel(P.aso);
  const rows = await api('keywords', { app: S.game, store: S.store });
  const countries = S.store === 'apple' ? (CFG.appleMarket || {}).countries || ['us'] : a.countries;
  table($('#aT'), rows, [
    { k: 'country', t: 'Country', f: x => x.country.toUpperCase() }, { k: 'term', t: 'Keyword', f: x => `<a href="#/kw/${x.store}/${x.country}/${encodeURIComponent(x.term)}"><b>${esc(x.term)}</b></a>` },
    { k: 'rank', t: 'Rank', num: 1, f: x => !x.ours ? '<span class="dim">no app</span>' : x.rank == null ? '<span class="dim">next run</span>' : x.rank ? `<b>#${x.rank}</b>` : '<span class="dim">&gt;30</span>', v: x => x.rank == null ? null : x.rank || 99 },
    { k: 'chg', t: '7 d', num: 1, f: x => x.rank == null || x.rank7 == null ? '<span class="dim">-</span>' : (x.rank7 || 99) > (x.rank || 99) ? `<span class="up">${icon('up')} ${(x.rank7 || 99) - (x.rank || 99)}</span>` : (x.rank7 || 99) < (x.rank || 99) ? `<span class="down">${icon('down')} ${(x.rank || 99) - (x.rank7 || 99)}</span>` : '=', v: x => x.rank7 == null ? null : (x.rank7 || 99) - (x.rank || 99) },
    { k: 'trend', t: 'Trend', f: x => spark(x.history.map(h => h.rank), true), v: x => x.history.length },
    ...kwSigCols(),
    { k: 'top3', t: 'Top 3', f: x => `<div style="display:flex;gap:4px">${x.top3.map(t => `<a href="${gLink(x.store, t.appId)}" title="${esc(t.title)}">${appImg(t.icon, 'ic')}</a>`).join('')}</div>`, v: x => x.top3.map(t => t.title).join(' | ') },
    { k: 'x', t: '', f: x => `<button class="btn ghost small del" data-c="${x.country}" data-t="${esc(x.term)}" title="stop tracking">${icon('x')}</button>`, v: () => '' }],
    { name: 'aso_' + S.game, sort: 'sugg', tools: `<input type="text" id="aN" placeholder="add keyword" style="width:200px"><select id="aC">${countries.map(c => `<option value="${c}">${c.toUpperCase()}</option>`).join('')}</select><button class="btn small" id="aAdd">${icon('plus')} Track</button>`,
      after: el => $$('.del', el).forEach(b => b.onclick = async () => { await post('unkeyword', { store: S.store, country: b.dataset.c, term: b.dataset.t }); P.aso(); }) });
  $('#aAdd').onclick = async () => { const t = $('#aN').value.trim(); if (!t) return; await post('keyword', { store: S.store, country: $('#aC').value, term: t, app: S.game }); P.aso(); };
};

P.comp = async () => {
  view().innerHTML = ph(`Competitors: ${esc(S.game)}`, 'The apps seen most often in the top 10 of our keywords, plus the ones added by hand: installs, growth, ratings and how many of our keywords they rank for.', gameSel()) + '<div id="cT"><div class="skel"></div></div>';
  bindGameSel(P.comp);
  const rows = await api('competitors', { app: S.game, store: S.store });
  table($('#cT'), rows, [{ k: 'title', t: 'Game', f: x => gCell({ ...x, appId: x.id }), v: x => x.title }, { k: 'installs', t: 'Installs', num: 1, f: x => fN(x.installs) },
    { k: 'perDay', t: 'Installs / day', num: 1, f: x => `${x.store === 'apple' ? '<span class="dim">not published</span>' : fD(x.perDay, 0)}` }, { k: 'score', t: 'Rating', num: 1, f: x => stars(x.score) },
    { k: 'ratings', t: 'Ratings', num: 1, f: x => fN(x.ratings) }, { k: 'keywordsRanked', t: 'Our keywords it ranks for', num: 1, f: x => `${x.keywordsRanked} / ${x.keywordsTracked} <span class="dim">avg #${x.avgRank ?? '-'}</span>` },
    { k: 'updated', t: 'Last update', f: x => `${esc(x.updated || '')} <span class="dim">v${esc(x.version || '')}</span>` }, { k: 'released', t: 'Released' }],
    { name: 'competitors', sort: 'installs', rowClass: x => x.ours ? 'ours' : '', tools: `<input type="text" id="cN" placeholder="add rival by package id" style="width:260px"><button class="btn small" id="cAdd">${icon('plus')} Add</button>` });
  $('#cAdd').onclick = async () => { const id = $('#cN').value.trim(); if (!id) return; await post('competitor', { store: S.store, id }); toast('Added: its data arrives with the next ASO collection.'); };
};

P.gap = async () => {
  view().innerHTML = ph(`Keyword gap: ${esc(S.game)}`, 'Phrases at least 3 rival listings use that our live listing does not. Score = rivals x (1 + 0.5 per extra word). "Suggested" = players type it (store autocomplete).', gameSel()) + '<div id="gI" class="dim" style="margin-bottom:8px"></div><div id="gT"><div class="skel"></div></div>';
  bindGameSel(P.gap);
  const r = await api('gap', { app: S.game, store: S.store });
  $('#gI').textContent = `${r.rivals} rival listings read · our live description ${r.ourChars} characters`;
  table($('#gT'), r.rows, [{ k: 'phrase', t: 'Phrase', f: x => `<a href="#/kw/${S.store}/${appCfg().countries[0]}/${encodeURIComponent(x.phrase)}"><b>${esc(x.phrase)}</b></a>` }, { k: 'score', t: 'Score', num: 1 }, { k: 'rivals', t: 'Rivals', num: 1 },
    { k: 'suggested', t: 'Suggested', f: x => x.suggested === 'yes' ? '<span class="tag good">yes</span>' : `<span class="dim">${esc(x.suggested)}</span>` }, { k: 'usedBy', t: 'Used by', f: x => `<span class="dim">${esc(x.usedBy.join(', '))}</span>`, v: x => x.usedBy.join(', ') },
    { k: 'tr', t: '', f: x => x.tracked ? '<span class="tag good">tracked</span>' : `<button class="btn ghost small trk" data-t="${esc(x.phrase)}">${icon('plus')} Track</button>`, v: x => x.tracked ? 1 : 0 }],
    { name: 'gap', sort: 'score', tools: `<button class="btn ghost small" id="gChk">Check top 30 in autocomplete</button>`, after: el => $$('.trk', el).forEach(b => b.onclick = async () => { await post('keyword', { store: S.store, country: appCfg().countries[0], term: b.dataset.t, app: S.game }); b.outerHTML = '<span class="tag good">tracked</span>'; }) });
  $('#gChk').onclick = async () => { $('#gChk').disabled = true; const { job: id } = await post('gapcheck', { app: S.game, store: S.store }); await job(id, j => $('#gI').textContent = j.progress); P.gap(); };
};

P.reviews = async () => {
  view().innerHTML = ph(`Reviews: ${esc(S.game)} and rivals`, 'Newest reviews grouped into themes (ads, crashes, bugs, progress lost, pay to win, grind, energy, controls, content, fun).', gameSel()) + '<div id="rS"><div class="skel"></div></div><div class="bar" style="margin-top:14px"><select id="rA"></select><select id="rSt"><option value="">all stars</option>' + [1, 2, 3, 4, 5].map(s => `<option>${s}</option>`).join('') + '</select><select id="rTh"><option value="">all themes</option></select></div><div class="card" id="rL"></div>';
  bindGameSel(P.reviews);
  const base = await api('reviews', { app: S.game, store: S.store });
  $('#rA').innerHTML = base.per.map(p => `<option value="${esc(p.id)}">${esc(p.title)} (${p.n})</option>`).join(''); $('#rTh').innerHTML += base.themeNames.map(t => `<option>${esc(t)}</option>`).join('');
  table($('#rS'), base.per, [{ k: 'title', t: 'Game', f: p => gCell({ ...p, appId: p.id, store: S.store }), v: p => p.title }, { k: 'n', t: 'Reviews', num: 1 }, { k: 'avg', t: 'Avg stars', num: 1, f: p => stars(p.avg) },
    { k: 'neg', t: 'Negative', num: 1, f: p => Math.round(100 * p.themes._neg / p.themes._total) + '%', v: p => p.themes._neg / p.themes._total },
    ...base.themeNames.map(t => ({ k: t, t, num: 1, f: p => p.themes[t].n ? `${p.themes[t].n}<span class="dim"> / ${p.themes[t].neg} neg</span>` : '<span class="dim">0</span>', v: p => p.themes[t].n }))], { name: 'review_themes', sort: 'n' });
  const draw = async () => {
    const r = await api('reviews', { store: S.store, id: $('#rA').value, stars: $('#rSt').value, theme: $('#rTh').value });
    $('#rL').innerHTML = r.list.map(x => `<div class="rv"><div class="m"><span class="stars">${Array.from({ length: x.score }, () => icon('star')).join('')}</span> ${esc(x.date)} · v${esc(x.version)} · ${x.thumbs} helpful ${x.themes.map(t => `<span class="tag">${esc(t)}</span>`).join(' ')}</div>${x.title ? `<b>${esc(x.title)}</b><br>` : ''}${esc(x.text)}${x.reply ? `<div class="m" style="margin-top:4px">Developer reply: ${esc(x.reply)}</div>` : ''}</div>`).join('') || '<div class="empty">No reviews for this filter.</div>';
  };
  ['#rA', '#rSt', '#rTh'].forEach(s => $(s).onchange = draw); await draw();
};

P.audit = async () => {
  view().innerHTML = ph(`Listing audit: ${esc(S.game)}`, 'Our listing file (every locale) and the live Play page against Play limits, metadata-policy words (same rules as the studio gate listing_check.py) and keyword coverage.', gameSel() + ` <button class="btn" id="aB">${icon('copy')} ASO brief for Claude</button>`) + '<div id="aT"><div class="skel"></div></div><div id="aD" style="margin-top:14px"></div>';
  bindGameSel(P.audit);
  const r = await api('audit', { app: S.game });
  table($('#aT'), r.rows, [{ k: 'source', t: 'Source' }, { k: 'locale', t: 'Locale' }, { k: 'score', t: 'Score', num: 1, f: x => meter(x.score) },
    { k: 'title', t: 'Title', num: 1, f: x => `${x.fields[0].len}/30`, v: x => x.fields[0].len }, { k: 'short', t: 'Short', num: 1, f: x => `${x.fields[1].len}/80`, v: x => x.fields[1].len }, { k: 'full', t: 'Full', num: 1, f: x => `${x.fields[2].len}/4000`, v: x => x.fields[2].len },
    { k: 'cov', t: 'Keywords covered', num: 1, f: x => x.coverage.length ? `${x.coverage.filter(c => c.inTitle || c.inShort || c.inFull).length}/${x.coverage.length}` : '<span class="dim">none for this language</span>', v: x => x.coverage.filter(c => c.inTitle || c.inShort || c.inFull).length },
    { k: 'problems', t: 'Problems', num: 1, f: x => x.problems.length ? `<a href="#" class="pr" data-i="${r.rows.indexOf(x)}"><span class="warn">${x.problems.length}</span></a>` : '<span class="up">0</span>', v: x => x.problems.length }],
    { name: 'audit', after: el => $$('.pr', el).forEach(a => a.onclick = e => { e.preventDefault(); const x = r.rows[+a.dataset.i]; $('#aD').innerHTML = `<div class="card"><div class="ch"><h3>${esc(x.source)} · ${esc(x.locale)}</h3></div><div class="cb"><ul>${x.problems.map(p => `<li class="warn">${esc(p)}</li>`).join('')}</ul></div></div>`; }) });
  $('#aB').onclick = async () => { const b = await api('brief', { app: S.game, store: S.store }); await navigator.clipboard.writeText(b.markdown).catch(() => {}); $('#aD').innerHTML = `<div class="card"><div class="ch"><h3>ASO brief (copied)</h3></div><div class="cb"><textarea class="md">${esc(b.markdown)}</textarea></div></div>`; };
};

async function ideaBrief(q) {
  const b = await api('ideabrief', { store: S.store, ...q });
  await navigator.clipboard.writeText(b.markdown).catch(() => {});
  $('#ib')?.remove();
  view().insertAdjacentHTML('afterbegin', `<div class="card" id="ib" style="margin-bottom:14px"><div class="ch"><h3>Idea brief (copied to the clipboard)</h3><small>market evidence for the creative-producer skill: paste it to Claude and ask for concepts</small><span class="sp"></span><button class="btn ghost small" onclick="document.getElementById('ib').remove()">${icon('x')} Close</button></div><div class="cb"><textarea class="md">${esc(b.markdown)}</textarea></div></div>`);
  window.scrollTo({ top: 0, behavior: 'smooth' });
}


// ---------- SL-05 AI pages (local Claude CLI; cost shown before Run, actual cost after) ----------
const modelSeg = id => seg(id, [['sonnet', 'Sonnet (cheaper)'], ['opus', 'Opus (stronger)']], 'sonnet');
async function aiBox(el, tool, params, render) {
  const est = await api('aiestimate', { tool, ...params() });
  el.innerHTML = `<div class="card"><div class="cb" style="display:flex;gap:12px;align-items:center;flex-wrap:wrap"><button class="btn" id="aiRun">${icon('sparkle')} Run</button>
    <span class="dim" id="aiEst">about $${est.usd.toFixed(3)} of Claude usage (${fT(est.chars)} prompt characters, ${esc(est.basis)})</span></div><div class="cb" id="aiOut" style="display:none"></div></div>`;
  $('#aiRun', el).onclick = async () => {
    $('#aiRun', el).disabled = true; const o = $('#aiOut', el); o.style.display = ''; o.innerHTML = '<div class="prog"><i style="width:30%"></i></div><span class="dim" id="aiP">starting</span>';
    const { job: id } = await post('ai', { tool, ...params() });
    const j = await job(id, x => { const p = $('#aiP', el); if (p && x) p.textContent = x.progress; });
    $('#aiRun', el).disabled = false;
    if (j.error) { o.innerHTML = `<div class="note">${esc(j.error)}</div>`; return; }
    o.innerHTML = `<div class="dim" style="margin-bottom:8px">Done with ${esc(j.result.model || '')} · actual cost $${(j.result.cost || 0).toFixed(4)}</div>` + render(j.result);
    bindCopy(o, j.result);
  };
}
const copyBtn = (key, label) => `<button class="btn ghost small" data-copy="${key}">${icon('copy')} ${label}</button>`;
function bindCopy(el, res) {
  $$('[data-copy]', el).forEach(b => b.onclick = async () => {
    const k = b.dataset.copy, txt = k.split('.').reduce((o, p) => o && o[p], res);
    try {
      if (k === 'html') await navigator.clipboard.write([new ClipboardItem({ 'text/html': new Blob([res.html], { type: 'text/html' }), 'text/plain': new Blob([res.post], { type: 'text/plain' }) })]);
      else await navigator.clipboard.writeText(typeof txt === 'string' ? txt : JSON.stringify(txt, null, 1));
      b.textContent = 'Copied';
    } catch (e) { b.textContent = 'Copy failed: ' + e.message; }
  });
}
const gamePicker = (id, cur) => `<input type="search" id="${id}" value="${esc(cur || '')}" placeholder="package id or search a game" style="width:340px" list="${id}L"><datalist id="${id}L"></datalist>`;
function bindPicker(id) {
  const inp = $('#' + id); let t;
  inp.oninput = () => { clearTimeout(t); t = setTimeout(async () => { if (inp.value.length < 2 || inp.value.includes('.')) return; const r = await api('search', { store: S.store, q: inp.value }); $('#' + id + 'L').innerHTML = r.rows.slice(0, 12).map(g => `<option value="${esc(g.appId)}">${esc(g.title)}</option>`).join(''); }, 250); };
}

P.aiwriter = async () => {
  const ours = appCfg();
  view().innerHTML = ph('ASO Writer', 'Title options, short and full description for any game, from its live listing, the keywords StoreLens tracks and the top rival listings. The draft must pass the Google Play rules of the studio gate before it is marked ready.') +
    `<div class="bar"><span class="lbl">Game</span>${gamePicker('wG', ours.play)}<span class="lbl">Language</span><input type="text" id="wL" value="en-US" style="width:80px"><span class="lbl">Model</span>${modelSeg('wM')}</div>
    <div class="bar"><input type="text" id="wK" placeholder="keywords to target, comma separated (empty = tracked keywords of the game)" style="flex:1"><input type="text" id="wN" placeholder="notes (facts, tone)" style="flex:1"></div><div id="wBox"></div>`;
  bindPicker('wG'); let model = 'sonnet'; onSeg('wM', v => { model = v; });
  const params = () => ({ id: $('#wG').value.trim(), store: S.store, locale: $('#wL').value, keywords: $('#wK').value ? $('#wK').value.split(',').map(s => s.trim()).filter(Boolean) : [], notes: $('#wN').value, model });
  await aiBox($('#wBox'), 'asowriter', () => ({ ...params(), keywords: params().keywords.join(',') }), r => {
    const x = r.result || {};
    return `<div style="margin-bottom:10px"><span class="tag ${r.problems.length ? 'bad' : 'good'}">${esc(r.status)}</span> ${r.problems.length ? `<span class="down">${esc(r.problems.join('; '))}</span>` : ''}</div>
      <h3>Title options</h3>${(x.titles || []).map((t, i) => `<div style="padding:6px 0"><b>${esc(t.text)}</b> <span class="dim">(${[...(t.text || '')].length}/30)</span> ${copyBtn('result.titles.' + i + '.text', 'Copy')}<br><span class="dim">${esc(t.why)}</span></div>`).join('')}
      <h3>Short description <span class="dim">(${[...(x.short || '')].length}/80)</span> ${copyBtn('result.short', 'Copy')}</h3><p>${esc(x.short)}</p>
      <h3>Full description <span class="dim">(${[...(x.full || '')].length}/4000)</span> ${copyBtn('result.full', 'Copy')}</h3><p style="white-space:pre-wrap">${esc(x.full)}</p>
      <h3>Keywords used</h3><div class="chips">${(x.keywordsUsed || []).map(k => `<a href="#/kw/${S.store}/${S.country}/${encodeURIComponent(k)}">${esc(k)}</a>`).join('')}</div><p class="dim">${esc(x.notes || '')}</p>`;
  });
};

P.aiaudit = async () => {
  view().innerHTML = ph('ASO Auditor', 'Claude audits a live Google Play listing: the studio rule check, keyword coverage, review themes and the genre\'s top rivals go in; findings with exact fixes come out.') +
    `<div class="bar"><span class="lbl">Game</span>${gamePicker('aG', appCfg().play)}<span class="lbl">Model</span>${modelSeg('aM')}</div><div id="aBox"></div>`;
  bindPicker('aG'); let model = 'sonnet'; onSeg('aM', v => { model = v; });
  await aiBox($('#aBox'), 'asoaudit', () => ({ id: $('#aG').value.trim(), store: S.store, model }), r => {
    const x = r.result || {};
    return `<div class="kpis" style="margin-bottom:10px"><div class="kpi"><div class="k">Listing score</div><div class="v">${esc(x.score)}</div></div><div class="kpi"><div class="k">Rule problems</div><div class="v">${r.rules.problems.length}</div></div></div><p>${esc(x.summary || '')}</p>
      <table><thead><tr><th>Severity</th><th>Area</th><th>Finding</th><th>Fix</th></tr></thead><tbody>${(x.findings || []).map(f => `<tr><td><span class="tag ${f.severity === 'high' ? 'bad' : f.severity === 'medium' ? 'hf' : ''}">${esc(f.severity)}</span></td><td>${esc(f.area)}</td><td>${esc(f.finding)}</td><td>${esc(f.fix)}</td></tr>`).join('')}</tbody></table>`;
  });
};

P.aiideas = async () => {
  view().innerHTML = ph('AI Ideas', 'Game concepts from live market evidence: possible hits, top grossing, rising mechanics, the category verdict and new releases of the chosen genre and country (the Idea brief), plus optional reference games.') +
    `<div class="bar"><span class="lbl">Mode</span>${seg('iM', [['variation', 'Variation'], ['mix', 'Mixing'], ['skin', 'Skin swap'], ['trend', 'Trend aligned']], 'variation')}<span class="lbl">Genre</span>${genreSel('iG', 'GAME_PUZZLE', false)}<span class="lbl">Country</span>${countrySel('iC', S.country)}<span class="lbl">Model</span>${modelSeg('iMo')}</div>
    <div class="bar">${gamePicker('iR', '')}<input type="text" id="iT" placeholder="new theme (skin swap)" style="width:200px"><input type="text" id="iN" placeholder="notes" style="flex:1"></div><div id="iBox"></div>`;
  bindPicker('iR'); let mode = 'variation', model = 'sonnet'; onSeg('iM', v => { mode = v; }); onSeg('iMo', v => { model = v; });
  await aiBox($('#iBox'), 'ideas', () => ({ mode, genre: $('#iG').value, country: $('#iC').value, refs: $('#iR').value ? [$('#iR').value.trim()] : [], theme: $('#iT').value, notes: $('#iN').value, store: S.store, model }), r =>
    `<div class="grid g2">${((r.result || {}).concepts || []).map(c => `<div class="card"><div class="ch"><h3>${esc(c.name)}</h3></div><div class="cb"><p><b>${esc(c.oneLiner)}</b></p><p><span class="dim">Core loop:</span> ${esc(c.coreLoop)}</p>
      <p><span class="dim">Borrows from:</span> ${esc((c.borrowsFrom || []).join(', '))}</p><p><span class="dim">Rising mechanics:</span> ${esc((c.risingMechanics || []).join(', '))}</p><p><span class="dim">Market:</span> ${esc(c.market)}</p>
      <p><span class="dim">Why now:</span> ${esc(c.whyNow)}</p><p><span class="dim">Risks:</span> ${esc((c.risks || []).join('; '))}</p></div></div>`).join('')}</div>`);
};

P.aichat = async () => {
  view().innerHTML = ph('AI Chat', 'Ask about the market. Claude answers only from StoreLens data (hits, grossing, opportunity, trends, new releases, CPI, retention, publishers and games matching your question) and cites the facts it used.') +
    `<div class="bar"><textarea id="cQ" placeholder="e.g. Which casual mechanics grew this week in Brazil, and what does an install cost there?" style="flex:1;height:70px;border:1px solid var(--line);border-radius:8px;padding:8px;font:inherit"></textarea></div>
    <div class="bar"><span class="lbl">Country</span>${countrySel('cC', S.country)}<span class="lbl">Genre</span><select id="cG"><option value="">all games</option>${(MS.categories || []).filter(g => g !== 'GAME').map(g => `<option value="${g}">${gName(g)}</option>`).join('')}</select><span class="lbl">Model</span>${modelSeg('cM')}</div><div id="cBox"></div>`;
  let model = 'sonnet'; onSeg('cM', v => { model = v; });
  await aiBox($('#cBox'), 'chat', () => ({ question: $('#cQ').value, country: $('#cC').value, genre: $('#cG').value, store: S.store, model }), r => `<div style="white-space:pre-wrap">${esc(r.answer)}</div>`);
};

function articleView(a) {
  const st = a.status === 'ready' ? '<span class="tag good">ready: every number found in StoreLens data</span>' : `<span class="tag bad">needs review: ${a.factCheck.unsupported.length} number(s) not found in the data</span> <span class="down">${esc(a.factCheck.unsupported.join(', '))}</span>`;
  return `<div style="margin-bottom:12px">${st} <span class="dim">· data ${esc(a.dataDay)} · ${esc(a.model)} · $${(a.cost || 0).toFixed(4)}</span></div>
    <div class="grid g2"><div class="card"><div class="ch"><h3>LinkedIn post</h3><small>plain text, ${a.post.length} / 3000 characters</small><span class="sp"></span>${copyBtn('post', 'Copy post')}</div><div class="cb"><textarea class="md" readonly style="height:420px">${esc(a.post)}</textarea></div></div>
    <div class="card"><div class="ch"><h3>LinkedIn article</h3><small>rich text: paste into LinkedIn's article editor</small><span class="sp"></span>${copyBtn('html', 'Copy article')}</div><div class="cb li-preview" style="max-height:460px;overflow:auto">${a.html}</div></div></div>
    <div class="card" style="margin-top:14px"><div class="ch"><h3>Charts</h3><small>1200 x 675 PNG from StoreLens data; insert at the [Chart N] markers</small></div><div class="cb" style="display:grid;grid-template-columns:repeat(auto-fill,minmax(320px,1fr));gap:12px">
      ${a.charts.map(c => `<div><img src="${fileUrl(`articles/${a.id}/${c.file}`)}" style="width:100%;border:1px solid var(--line);border-radius:8px"><div style="margin-top:6px"><b>Chart ${c.n}</b> ${esc(c.title)} <a class="btn ghost small" href="${fileUrl(`articles/${a.id}/${c.file}`)}" download="storelens_${a.id}_chart${c.n}.png">${icon('download')} PNG</a> <button class="btn ghost small" data-img="${fileUrl(`articles/${a.id}/${c.file}`)}">${icon('copy')} Copy image</button></div><div class="dim" style="font-size:11.5px">${esc(c.source)}</div></div>`).join('') || '<span class="dim">no chart</span>'}</div></div>
    ${a.poll ? `<div class="card" style="margin-top:14px"><div class="ch"><h3>LinkedIn poll</h3><span class="sp"></span>${copyBtn('pollText', 'Copy poll')}</div><div class="cb"><b>${esc(a.poll.question)}</b><ol>${(a.poll.options || []).map(o => `<li>${esc(o)}</li>`).join('')}</ol></div></div>` : ''}
    <div class="card" style="margin-top:14px"><div class="ch"><h3>Fact check</h3><small>${a.factCheck.checked} numbers checked against the StoreLens data pack</small></div><div class="cb" style="font-size:12px;max-height:240px;overflow:auto">${a.facts.map(f => `<div><b>${esc(f.id)}</b> ${esc(f.text)}</div>`).join('')}</div></div>`;
}
function bindArticle(el, a) {
  a.pollText = a.poll ? `${a.poll.question}\n${(a.poll.options || []).map((o, i) => `${i + 1}. ${o}`).join('\n')}` : '';
  bindCopy(el, a);
  $$('[data-img]', el).forEach(b => b.onclick = async () => { try { const blob = await (await fetch(b.dataset.img)).blob(); await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]); b.textContent = 'Copied'; } catch (e) { b.textContent = 'Copy failed'; } });
}

P.articles = async (q, id) => {
  if (id) { const a = await api('article', { id }); view().innerHTML = ph(esc(a.article.title), `Brief: ${esc(a.brief)}`, '<a class="btn ghost" href="#/articles">All articles</a>') + articleView(a); bindArticle(view(), a); return; }
  const list = await api('articles');
  view().innerHTML = ph('Articles for LinkedIn', 'Write what the store report should be about: Claude writes it from StoreLens facts only (every number is checked), draws the charts from the same data and adds a LinkedIn poll. Copy the post or the article straight into LinkedIn.') +
    `<div class="card" style="margin-bottom:14px"><div class="cb"><textarea id="arB" placeholder="What should the article be about? e.g. Where puzzle games are cheapest to grow in Q4: CPI by country, the mechanics rising in the charts, and the new releases scaling fastest" style="width:100%;height:90px;border:1px solid var(--line);border-radius:8px;padding:10px;font:inherit"></textarea>
    <div class="toolbar" style="margin-top:10px;padding:0"><span class="lbl dim">Market</span>${countrySel('arC', S.country)}<span class="lbl dim">Genre</span><select id="arG"><option value="">all games</option>${(MS.categories || []).filter(g => g !== 'GAME').map(g => `<option value="${g}">${gName(g)}</option>`).join('')}</select>
    <span class="lbl dim">Format</span>${seg('arF', [['article', 'Article + post'], ['post', 'Post only']], 'article')}<span class="lbl dim">Model</span>${modelSeg('arM')}</div></div></div><div id="arBox"></div>
    <div class="card" style="margin-top:14px"><div class="ch"><h3>Past articles</h3></div><div id="arL"></div></div>`;
  let fmt = 'article', model = 'sonnet'; onSeg('arF', v => { fmt = v; }); onSeg('arM', v => { model = v; });
  table($('#arL'), list, [{ k: 'title', t: 'Title', f: x => `<a href="#/articles/${x.id}"><b>${esc(x.title)}</b></a><div class="dim" style="font-size:12px">${esc(x.brief.slice(0, 120))}</div>` }, { k: 'status', t: 'Status', f: x => `<span class="tag ${x.status === 'ready' ? 'good' : 'bad'}">${esc(x.status)}</span>` },
    { k: 'at', t: 'Written', f: x => esc(x.at.slice(0, 16).replace('T', ' ')) }, { k: 'cost', t: 'Cost', num: 1, f: x => '$' + (x.cost || 0).toFixed(3) }], { name: 'articles', sort: 'at', empty: 'No article yet.' });
  await aiBox($('#arBox'), 'article', () => ({ brief: $('#arB').value, country: $('#arC').value, genre: $('#arG').value, length: fmt, store: S.store, model }), a => { setTimeout(() => bindArticle($('#arBox'), a), 0); return articleView(a); });
};


// SL-06 (owner 2026-12-03 "keywords also should be a real data"): what the store itself shows, no 0-100 score on screen.
// Autocomplete = after how many typed letters the store offers the phrase, and its place in that list; the top results = Play's own install counter.
const sugTxt = g => !g ? '<span class="dim">-</span>' : g.suggestPrefix == null ? '<span class="dim" title="the store autocomplete did not offer this phrase">not offered</span>'
  : `<span title="typed &quot;${esc(g.suggestPrefix)}&quot; (${g.typed} of ${g.termLen} letters): offered as suggestion #${g.suggestPos}">after ${g.typed} letters · #${g.suggestPos}</span>`;
const sugSort = g => !g || g.suggestPrefix == null ? 999 : g.typed * 10 + g.suggestPos;
function kwSigCols() {
  return [{ k: 'sugg', t: 'Store autocomplete', num: 1, f: x => sugTxt(x.sig), v: x => -sugSort(x.sig) },
    { k: 'titles', t: 'Top 10 with it in the title', num: 1, f: x => x.sig ? `${x.sig.titleMatches} <span class="dim">of ${x.sig.topN}</span>` : '-', v: x => x.sig ? x.sig.titleMatches : -1 },
    { k: 'topinst', t: 'Top results: median installs', num: 1, f: x => x.sig && x.sig.topMedianInstalls != null ? fN(x.sig.topMedianInstalls) + (x.sig.top10M ? ` <span class="dim">${x.sig.top10M} with 10M+</span>` : '') : '<span class="dim">' + (S.store === 'apple' ? 'not published' : '-') + '</span>', v: x => x.sig ? x.sig.topMedianInstalls ?? -1 : -1 }];
}
// SL-06 published revenue: a company's / game's own published number with its period and source link, else "not published"
const revMoney = (v, cur) => (cur === 'EUR' ? '€' : cur === 'USD' ? '$' : cur + ' ') + (v >= 1e9 ? (v / 1e9).toFixed(2) + 'B' : (v / 1e6).toFixed(1) + 'M');
const revLine = r => `<b>${revMoney(r.value, r.currency)}</b> <span class="dim">${esc(r.period)} · ${esc(r.basis)}</span> <a href="${esc(r.url)}" target="_blank" rel="noopener" title="${esc(r.quote)}">${esc(r.source)}</a>`;
const revCell = list => list && list.length ? `${revMoney(list[0].value, list[0].currency)} <span class="dim">${esc(list[0].period)}</span>` : '<span class="dim">not published</span>';
// ---------- status, search, router ----------
async function status() {
  try {
    MS = await api('marketstatus');
    const mr = MS.run, crawling = mr && mr.status === 'crawling';
    $('#status').innerHTML = `<span>${crawling ? `<span class="warn">Market crawl running</span> · ${esc((mr.tail || []).slice(-1)[0] || '')}` : `Market: ${MS.lastPlay ? `Google Play ${MS.lastPlay}` : 'no crawl yet'}${MS.lastApple ? ` · App Store ${MS.lastApple}` : ''} · ${fT(MS.catalog)} games · ${MS.daysPlay} day(s) of history${mr ? ` · last crawl <span class="${mr.status}">${mr.status}</span> (${fT(mr.requests)} requests)` : ''}`}</span>
      <span style="flex:1"></span>${crawling ? '' : `<button class="btn ghost small" id="crawlBtn" title="${esc(MS.cost)}">Crawl market now</button>`}`;
    const cb = $('#crawlBtn'); if (cb) cb.onclick = async () => { const r = await post('crawl', {}); toast(r.ok ? 'Market crawl started (about 1.5-2 h).' : r.error); status(); };
  } catch (e) { $('#status').innerHTML = `<span class="err">Server: ${esc(e.message)}</span>`; }
}
function bindSearch() {
  const inp = $('#gs'), res = $('#gsr'); let t;
  inp.oninput = () => { clearTimeout(t); t = setTimeout(async () => {
    const q = inp.value.trim(); if (q.length < 2) { res.style.display = 'none'; return; }
    const r = await api('search', { store: S.store, q }), pubs = [...new Set(r.rows.map(x => x.developer).filter(d => d && d.toLowerCase().includes(q.toLowerCase())))].slice(0, 4);
    res.innerHTML = r.rows.slice(0, 8).map(x => `<a href="${gLink(S.store, x.appId)}">${appImg(x.icon, 'ic')}<div><b>${esc(x.title)}</b><div class="dim" style="font-size:12px">${esc(x.developer || '')} · ${fT(x.installs)} installs</div></div></a>`).join('')
      + pubs.map(p => `<a href="#/pub/${S.store}/${encodeURIComponent(p)}">${I.building}<div><b>${esc(p)}</b><div class="dim" style="font-size:12px">publisher</div></div></a>`).join('')
      + `<a href="#/kw/${S.store}/${S.country}/${encodeURIComponent(q)}">${I.explorer}<div><b>Keyword "${esc(q)}"</b><div class="dim" style="font-size:12px">popularity, difficulty and who ranks</div></div></a>`
      + `<a href="#/search?q=${encodeURIComponent(q)}">${I.list}<div><b>All ${r.rows.length} games for "${esc(q)}"</b></div></a>`;
    res.style.display = 'block'; }, 220); };
  inp.onkeydown = e => { if (e.key === 'Enter') { location.hash = `#/search?q=${encodeURIComponent(inp.value.trim())}`; res.style.display = 'none'; } };
  res.onclick = () => { res.style.display = 'none'; };
  document.addEventListener('click', e => { if (!e.target.closest('.gsearch')) res.style.display = 'none'; });
}

async function route() {
  const h = location.hash.replace(/^#\/?/, '') || 'home';
  const [path, qs] = h.split('?'), parts = path.split('/'), name = parts[0], q = Object.fromEntries(new URLSearchParams(qs || ''));
  drawNav(name);
  document.title = `StoreLens · ${name}`;
  if (!P[name]) { location.hash = '#/home'; return; }
  view().innerHTML = '<div class="skel"></div>';
  try { await P[name](q, ...parts.slice(1)); bindCharts(view()); } catch (e) { view().innerHTML = `<div class="card"><div class="empty">Error: ${esc(e.message || e)} <button class="btn small" onclick="location.reload()">Retry</button></div></div>`; console.warn(e); }
}

(async () => {
  $('#logo').innerHTML = I.logo + '<span>StoreLens</span>';
  CFG = await api('config');
  await status();
  $('#ctx').innerHTML = `${seg('stSel', [['play', 'Google Play'], ['apple', 'App Store']], S.store)}<select id="ccSel" title="Country">${(MS.countries || ['us']).map(c => `<option value="${c}" ${c === S.country ? 'selected' : ''}>${c.toUpperCase()}</option>`).join('')}</select>`;
  onSeg('stSel', v => { S.store = localStorage.sl_store = v; route(); });
  $('#ccSel').onchange = e => { S.country = localStorage.sl_country = e.target.value; route(); };
  bindSearch();
  setInterval(status, 15000);
  window.addEventListener('hashchange', () => { route(); window.scrollTo(0, 0); });
  route();
})();
