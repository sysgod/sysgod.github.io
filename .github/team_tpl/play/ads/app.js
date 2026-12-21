// Ads team page (spec AC-02 §11b). window.AD = {api, key} comes from ads/key.bin (Team password gate in index.html).
// Every action is a JOB on the relay; the studio PC (Tools/AdCreatives/service/bridge.mjs) runs it and pushes the results back.
const AD = window.AD || { api: '', key: '' };
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtB = (n) => (n == null ? '' : n >= 1e6 ? (n / 1e6).toFixed(2) + ' MB' : (n / 1e3).toFixed(0) + ' KB');
const ago = (t) => { if (!t) return ''; const s = (Date.now() - t) / 1000; return s < 90 ? `${s | 0} s ago` : s < 5400 ? `${(s / 60) | 0} min ago` : s < 129600 ? `${(s / 3600) | 0} h ago` : new Date(t).toLocaleDateString(); };
const fileUrl = (p) => `${AD.api}/files/${p.split('/').map(encodeURIComponent).join('/')}?k=${encodeURIComponent(AD.key)}`;
async function api(method, p, body) {
  const r = await fetch(AD.api + p, { method, headers: { 'X-AD-Read': AD.key, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`); return j;
}
const author = () => (localStorage.ad_author || '').trim();
$('#author').value = author(); $('#author').addEventListener('change', (e) => { localStorage.ad_author = e.target.value.trim(); });

const S = { state: null, project: {}, poll: null, tab: {}, previewDev: localStorage.ad_dev || '390x844', land: false };
async function job(kind, project, params) {
  const r = await api('POST', '/api/job', { kind, project, params, author: author() || 'team' });
  toast(`Job ${r.id} queued: ${kind}${project ? ' ' + project : ''}`); await loadState(); return r.id;
}
function toast(t, bad) { const d = document.createElement('div'); d.textContent = t; d.className = 'card'; Object.assign(d.style, { position: 'fixed', right: '16px', bottom: '16px', zIndex: 50, background: bad ? '#fef3f2' : '#fff', maxWidth: '420px' }); document.body.appendChild(d); setTimeout(() => d.remove(), 4200); }
async function waitJob(id, onTick) {
  for (;;) { const j = await api('GET', `/api/job?id=${id}`); onTick && onTick(j); if (['done', 'error', 'cancelled'].includes(j.state)) return j; await new Promise((r) => setTimeout(r, 2500)); }
}

// ---------- state + polling ----------
async function loadState() {
  try { S.state = await api('GET', '/api/state'); } catch (e) { $('#view').innerHTML = `<div class="card err">Relay error: ${esc(e.message)}</div>`; return; }
  const b = S.state.bridge, pc = $('#pc');
  pc.className = 'pc ' + (b.online ? 'on' : 'off');
  pc.textContent = b.online ? (b.busy ? `PC busy: job ${b.busy.id} ${b.busy.kind} ${b.busy.project || ''}` : 'PC online') : `PC offline${b.seen ? ' (seen ' + ago(b.seen) + ')' : ''}`;
  const active = S.state.jobs.some((j) => j.state === 'new' || j.state === 'taken');
  clearTimeout(S.poll); S.poll = setTimeout(async () => { const before = JSON.stringify(S.state.jobs.map((j) => j.state)); await loadState();
    if (JSON.stringify(S.state.jobs.map((j) => j.state)) !== before) route(true); }, active ? 4000 : 20000);
}
const projects = () => (S.state && S.state.projects) || [];

// ---------- views ----------
function nav(id) { $$('.menu a').forEach((a) => a.classList.toggle('on', a.dataset.nav === id)); }
function viewProjects() {
  nav('projects');
  const q = (localStorage.ad_q || ''), f = localStorage.ad_f || 'all';
  const list = projects().filter((p) => (!q || (p.id + ' ' + p.name + ' ' + p.pitch).toLowerCase().includes(q.toLowerCase())) &&
    (f === 'all' || (f === 'out' && p.outputs) || (f === 'idea' && p.kind === 'idea') || (f === 'web' && p.web)));
  list.sort((a, b) => (b.kind === 'idea') - (a.kind === 'idea') || b.outputs - a.outputs || a.id.localeCompare(b.id));
  $('#view').innerHTML = `<h1>Projects</h1><p class="sub">Every studio project, found automatically: prototypes, productions, web builds and idea tests (${projects().length}).</p>
    <div class="row" style="margin-bottom:12px"><input type="search" id="q" placeholder="Search projects" value="${esc(q)}" style="min-width:260px">
    <div class="chips">${[['all', 'All'], ['out', 'With ads'], ['web', 'Has a web build'], ['idea', 'Ideas']].map(([k, l]) => `<label class="chip"><input type="radio" name="f" value="${k}" ${f === k ? 'checked' : ''}>${l}</label>`).join('')}</div>
    <a class="btn primary" href="#/new-idea" style="margin-left:auto">New idea</a></div>
    ${S.state && !S.state.projects ? '<div class="note">The studio PC has not pushed the project list yet.</div>' : ''}
    <div class="grid" id="plist">${list.map((p) => `<div class="card pcard" data-id="${esc(p.id)}"><div class="n">${esc(p.name)}</div>
      <div class="p">${esc(p.pitch || p.sources.join(' · '))}</div>
      ${p.kind === 'idea' ? '<span class="badge idea">idea</span>' : ''}${p.web ? '<span class="badge">web build</span>' : ''}${p.sources.includes('production') ? '<span class="badge">Unity</span>' : ''}
      ${p.outputs ? `<span class="badge out">${p.outputs} ad sets</span>` : ''}</div>`).join('') || '<div class="empty">No project matches.</div>'}</div>`;
  $('#q').addEventListener('input', (e) => { localStorage.ad_q = e.target.value; const c = e.target.selectionStart; viewProjects(); const n = $('#q'); n.focus(); n.setSelectionRange(c, c); });
  $$('input[name=f]').forEach((r) => r.addEventListener('change', () => { localStorage.ad_f = r.value; viewProjects(); }));
  $$('.pcard').forEach((c) => c.addEventListener('click', () => (location.hash = `#/p/${c.dataset.id}`)));
}

function jobsTable(jobs) {
  if (!jobs.length) return '<div class="empty">No jobs yet.</div>';
  return `<table><tr><th>#</th><th>Job</th><th>Project</th><th>State</th><th>Progress</th><th>By</th><th>When</th></tr>${jobs.map((j) => `<tr>
    <td>${j.id}</td><td>${esc(j.kind)}<div class="small mute">${esc(JSON.stringify(j.params || {})).slice(0, 90)}</div></td><td>${esc(j.project)}</td>
    <td><span class="badge ${j.state === 'done' ? 'pass' : j.state === 'error' ? 'fail' : j.state === 'taken' ? 'warn' : ''}">${esc(j.state)}</span></td>
    <td>${esc(j.error || j.progress || '')}${j.log ? `<details><summary>log</summary><pre class="log">${esc(j.log)}</pre></details>` : ''}${j.result ? `<details><summary>result</summary><pre class="log">${esc(JSON.stringify(j.result, null, 1))}</pre></details>` : ''}</td>
    <td>${esc(j.author || '')}</td><td class="small">${ago(j.created)}${j.state === 'new' ? ` <button data-cancel="${j.id}">Cancel</button>` : ''}</td></tr>`).join('')}</table>`;
}
function bindCancel(root) { $$('[data-cancel]', root).forEach((b) => b.addEventListener('click', async () => { await api('POST', '/api/cancel', { id: +b.dataset.cancel }); await loadState(); route(true); })); }
function viewJobs() {
  nav('jobs');
  const st = S.state ? S.state.storage : null;
  $('#view').innerHTML = `<h1>Jobs</h1><p class="sub">The studio PC runs one job at a time, in order.${st ? ` Storage on the relay: ${fmtB(st.used)} of ${fmtB(st.cap)}.` : ''}</p>${jobsTable(S.state ? S.state.jobs : [])}`;
  bindCancel($('#view'));
}
function viewNewIdea() {
  nav('new-idea');
  $('#view').innerHTML = `<h1>New idea test</h1><p class="sub">A project with no game yet. Мурка writes a short ad scene that shows the idea; the studio PC records it into
    social videos (TikTok, Reels, Shorts) and can pack the same scene as a playable ad. Test it with real ads, then type the results in.</p>
    <div class="card" style="max-width:720px"><label>Name (letters and digits, no spaces)<br><input type="text" id="iname" placeholder="CrowdCoins" style="width:100%"></label>
    <label style="display:block;margin-top:10px">Pitch: what the player does, what makes it fun, what the first 3 seconds show<br><textarea id="ipitch" placeholder="A crowd runner where every coin you grab becomes a new follower; at the end the crowd smashes a gate."></textarea></label>
    <label class="row small" style="margin-top:8px"><input type="checkbox" id="iwrite" checked> Мурка writes the scene from the pitch (uses Claude tokens; without it the project starts from the template scene)</label>
    <div class="row" style="margin-top:12px"><button class="primary" id="igo">Create</button><span id="ist" class="small mute"></span></div></div>`;
  $('#igo').addEventListener('click', async () => {
    const name = $('#iname').value.trim(), pitch = $('#ipitch').value.trim();
    if (!/^[A-Za-z][A-Za-z0-9_]{1,40}$/.test(name)) { $('#ist').textContent = 'Name: letters and digits, starting with a letter.'; return; }
    if (projects().some((p) => p.id.toLowerCase() === name.toLowerCase())) { $('#ist').textContent = 'A project with this name exists.'; return; }
    $('#igo').disabled = true;
    const id = await job('new-idea', name, { name, pitch, write: $('#iwrite').checked });
    const j = await waitJob(id, (x) => ($('#ist').textContent = `${x.state}: ${x.progress || ''}`));
    if (j.state === 'done') { await loadState(); location.hash = `#/p/${name}`; } else { $('#ist').textContent = 'Failed: ' + (j.error || j.state); $('#igo').disabled = false; }
  });
}

async function viewProject(id, tab, quiet) {
  nav('');
  if (!quiet || !S.project[id]) { try { S.project[id] = await api('GET', `/api/project?id=${encodeURIComponent(id)}`); } catch (e) { $('#view').innerHTML = `<div class="card err">${esc(e.message)}</div>`; return; } }
  const R = S.project[id], d = R.project, summary = projects().find((p) => p.id === id);
  tab = tab || S.tab[id] || 'videos'; S.tab[id] = tab;
  const head = `<a href="#/" class="small">All projects</a><h1>${esc(d ? d.name : summary ? summary.name : id)}</h1>
    <p class="sub">${esc((d && d.pitch) || (summary && summary.pitch) || '')}${d && d.store && d.store.play ? ` <a href="${esc(d.store.play)}" target="_blank" rel="noopener">Google Play</a>` : ''}
    ${R.ts ? ` <span class="small mute">updated ${ago(R.ts)}</span>` : ''} <button id="refresh" class="small">Reload from the PC</button></p>`;
  if (!d) {
    $('#view').innerHTML = head + `<div class="card empty">The studio PC has not sent this project's details yet.<br><br><button class="primary" id="load">Load it</button></div>`;
    $('#load').addEventListener('click', async () => { const j = await job('refresh', id, {}); await waitJob(j); viewProject(id, tab); });
    $('#refresh').addEventListener('click', () => $('#load').click()); return;
  }
  const tabs = [['videos', 'Videos'], ['playables', 'Playables'], ['variants', 'Variants'], ['results', 'Results'], ['jobs', 'Jobs']];
  $('#view').innerHTML = head + `<div class="tabs">${tabs.map(([k, l]) => `<a href="#/p/${esc(id)}/${k}" class="${k === tab ? 'on' : ''}">${l}</a>`).join('')}</div><div id="tab"></div>`;
  $('#refresh').addEventListener('click', async () => { const j = await job('refresh', id, {}); await waitJob(j); viewProject(id, tab); });
  ({ videos: tabVideos, playables: tabPlayables, variants: tabVariants, results: tabResults, jobs: tabJobs })[tab](id, R, d);
}
const variantSelect = (d, sel) => `<select class="vsel"><option value="">Base game</option>${d.variants.map((v) => `<option ${sel === v.name ? 'selected' : ''}>${esc(v.name)}</option>`).join('')}</select>`;
const webSource = (d) => d.sources.scene || d.sources.prototype;

function tabVideos(id, R, d) {
  const src = webSource(d), shots = (src && src.shots) || [];
  const social = d.formats.filter((f) => f.kind === 'social'), pubs = d.formats.filter((f) => f.kind === 'publisher');
  const chosen = new Set(JSON.parse(localStorage.ad_fmts || '["tiktok"]'));
  $('#tab').innerHTML = `${src ? `<div class="card"><h3 style="margin-top:0">Make videos</h3>
    <div class="small mute">Social</div><div class="chips">${social.map((f) => `<label class="chip"><input type="checkbox" name="fmt" value="${f.id}" ${chosen.has(f.id) ? 'checked' : ''}>${esc(f.label)} <span class="mute small">${f.w}x${f.h}</span></label>`).join('')}</div>
    <div class="small mute" style="margin-top:8px">Publishers</div><div class="chips">${pubs.map((f) => `<label class="chip"><input type="checkbox" name="fmt" value="${f.id}" ${chosen.has(f.id) ? 'checked' : ''}>${esc(f.label)}</label>`).join('')}</div>
    <div class="small mute" style="margin-top:8px">Shots ${shots.length ? '' : '(this source has no recorder plan yet: ask Claude / Мурка for one)'}</div><div class="chips">${shots.map((s) => `<label class="chip"><input type="checkbox" name="shot" value="${esc(s)}" checked>${esc(s)}</label>`).join('')}</div>
    <div class="row" style="margin-top:10px">${variantSelect(d)}<label class="chip"><input type="checkbox" id="rec"> Record again</label><button class="primary" id="mkv" ${shots.length ? '' : 'disabled'}>Make videos</button></div>
    <p class="small mute">Hook text, captions and the end card come from the project (or the variant's texts). Each video is checked for size, length, loudness, a moving first 3 s and the platform safe zone.</p></div>`
    : '<div class="note">This project has no web build, so the PC cannot record it. Upload a gameplay clip workflow is not in this version.</div>'}
    <div id="vlist">${d.outputs.videos.map((g) => `<h2>${esc(g.format)} <span class="small mute">${g.items.length} videos</span></h2>
      <div class="vids">${g.items.map((v) => `<div class="card"><video controls preload="metadata" playsinline src="${fileUrl(v.preview)}"></video>
        <div class="row small" style="margin-top:6px"><b>${esc(v.file.replace(/\.mp4$/, ''))}</b></div>
        <div class="row small">${v.ok == null ? '' : `<span class="badge ${v.ok ? 'pass' : 'fail'}">${v.ok ? 'PASS' : 'FAIL'}</span>`} ${fmtB(v.bytes)} <button data-full="${esc(v.full)}" class="small">Full file</button></div>
        <details><summary>checks</summary><table>${v.checks.map((c) => `<tr><td>${esc(c[0])}</td><td>${esc(c[1])}</td><td><span class="badge ${c[2] === 'PASS' ? 'pass' : 'fail'}">${c[2]}</span></td></tr>`).join('')}</table></details></div>`).join('')}</div>
      ${g.sheet ? `<details style="margin-top:8px"><summary>contact sheet</summary><img src="${fileUrl(g.sheet)}" style="max-width:100%"></details>` : ''}`).join('') || '<div class="empty">No videos yet.</div>'}</div>`;
  const mk = $('#mkv');
  mk && mk.addEventListener('click', async () => {
    const formats = $$('input[name=fmt]:checked').map((x) => x.value), only = $$('input[name=shot]:checked').map((x) => x.value);
    if (!formats.length || !only.length) return toast('Pick at least one format and one shot', true);
    localStorage.ad_fmts = JSON.stringify(formats);
    await job('video', id, { formats, only, record: $('#rec').checked, variant: $('.vsel').value || null });
  });
  $$('[data-full]').forEach((b) => b.addEventListener('click', async () => {
    const p = b.dataset.full, have = R.files.some((f) => f.p === p);
    if (have) { location.href = fileUrl(p); return; }
    b.disabled = true; b.textContent = 'Asking the PC…';
    const j = await job('fetch', id, { p }); const r = await waitJob(j);
    if (r.state === 'done') location.href = fileUrl(p); else toast('Fetch failed: ' + (r.error || r.state), true);
    b.disabled = false; b.textContent = 'Full file';
  }));
}

const DEVICES = [['390x844', 'iPhone 14'], ['375x667', 'iPhone SE'], ['412x915', 'Pixel 7'], ['360x780', 'Galaxy S'], ['820x1180', 'iPad Air']];
function tabPlayables(id, R, d) {
  const src = webSource(d), chosen = new Set(JSON.parse(localStorage.ad_nets || '[]'));
  $('#tab').innerHTML = `${src ? `<div class="card"><h3 style="margin-top:0">Make playable ads</h3>
    <div class="chips">${d.networks.map((n) => `<label class="chip ${n.verified ? '' : 'unv'}" title="${n.verified ? 'rules from the network\'s own page' : 'rules not confirmed on an official page: re-check before upload'}"><input type="checkbox" name="net" value="${n.id}" ${!chosen.size || chosen.has(n.id) ? 'checked' : ''}>${esc(n.label)}</label>`).join('')}</div>
    <div class="row" style="margin-top:10px">${variantSelect(d)}<label class="chip"><input type="checkbox" id="repack"> Reuse the last trace (faster, after a runtime change)</label><button class="primary" id="mkp">Make playables</button></div>
    <p class="small mute">The PC plays the game, keeps what the play really draws and plays, packs one file per network with its own install call, then runs every build headless: size, format, no network requests, end card, install tap. Dashed chips = network rules not confirmed on an official page.</p></div>`
    : '<div class="note">This project has no web build, so it cannot be packed as a playable.</div>'}<div id="plist"></div>`;
  const mk = $('#mkp');
  mk && mk.addEventListener('click', async () => {
    const nets = $$('input[name=net]:checked').map((x) => x.value); if (!nets.length) return toast('Pick at least one network', true);
    localStorage.ad_nets = JSON.stringify(nets);
    await job('playable', id, { nets: nets.length === d.networks.length ? ['all'] : nets, variant: $('.vsel').value || null, repack: $('#repack').checked });
  });
  const host = $('#plist');
  if (!d.outputs.playables.length) { host.innerHTML = '<div class="empty">No playables yet.</div>'; return; }
  host.innerHTML = d.outputs.playables.map((g, gi) => `<h2>${esc(g.tag)} <span class="small mute">built ${esc((g.built || '').slice(0, 16).replace('T', ' '))}${g.checked ? ', checked ' + esc(g.checked.slice(0, 16).replace('T', ' ')) : ''}</span></h2>
    <div class="split"><table><tr><th>Network</th><th>File</th><th>Size</th><th>Checks</th><th></th></tr>${g.builds.map((b, bi) => {
      const pc = b.bytes / b.limit;
      return `<tr><td><b>${esc(b.label)}</b></td><td class="small">${esc(b.format)}</td>
      <td style="min-width:150px">${fmtB(b.bytes)} / ${fmtB(b.limit)}<div class="bar"><i class="${pc > 1 ? 'over' : pc > 0.92 ? 'hi' : ''}" style="width:${Math.min(100, pc * 100).toFixed(0)}%"></i></div></td>
      <td>${b.ok == null ? '<span class="badge">not checked</span>' : `<span class="badge ${b.ok ? (b.checks.some((c) => c[1] === 'WARN') ? 'warn' : 'pass') : 'fail'}">${b.ok ? 'PASS' : 'FAIL'}</span>`}
        <details><summary>${b.checks.length} checks</summary><table>${b.checks.map((c) => `<tr><td>${esc(c[0])}</td><td><span class="badge ${c[1] === 'PASS' ? 'pass' : c[1] === 'WARN' ? 'warn' : 'fail'}">${c[1]}</span></td><td class="small">${esc(c[2])}</td></tr>`).join('')}</table>
        ${b.shot ? `<img src="${fileUrl(b.shot)}" style="width:150px;margin-top:6px;border-radius:6px">` : ''}</details></td>
      <td>${b.file ? `<a class="btn" href="${fileUrl(b.file)}" download>Download</a>` : ''} ${b.html ? `<button data-prev="${gi}:${bi}">Preview</button>` : ''}</td></tr>`; }).join('')}</table>
      <div id="pv${gi}"></div></div>`).join('');
  $$('[data-prev]').forEach((btn) => btn.addEventListener('click', () => { const [gi, bi] = btn.dataset.prev.split(':').map(Number); preview($(`#pv${gi}`), d.outputs.playables[gi].builds[bi]); }));
}
async function preview(host, b) {
  host.innerHTML = '<div class="small mute">Loading the playable…</div>';
  const html = await (await fetch(fileUrl(b.html))).text();
  const draw = () => {
    let [w, h] = S.previewDev.split('x').map(Number); if (S.land) [w, h] = [h, w];
    const k = Math.min(1, 640 / h, 420 / w);
    host.innerHTML = `<div class="row small" style="margin-bottom:8px"><select id="dev">${DEVICES.map(([v, l]) => `<option value="${v}" ${v === S.previewDev ? 'selected' : ''}>${l} ${v}</option>`).join('')}</select>
      <label class="chip"><input type="checkbox" id="land" ${S.land ? 'checked' : ''}> Landscape</label><button id="again">Restart</button></div>
      <div class="phone"><div class="phonebox" style="width:${w * k}px;height:${h * k}px"><iframe id="pframe" title="${esc(b.label)} playable" sandbox="allow-scripts allow-popups" style="width:${w}px;height:${h}px;transform:scale(${k})"></iframe></div></div>
      <div class="small mute" style="margin-top:6px">${esc(b.label)} build, ${fmtB(b.bytes)}. The install tap opens the store in a new tab here.</div>`;
    const url = URL.createObjectURL(new Blob([html], { type: 'text/html' }));
    $('#pframe', host).src = url;
    $('#dev', host).addEventListener('change', (e) => { S.previewDev = localStorage.ad_dev = e.target.value; draw(); });
    $('#land', host).addEventListener('change', (e) => { S.land = e.target.checked; draw(); });
    $('#again', host).addEventListener('click', draw);
  };
  draw();
}

function tabVariants(id, R, d) {
  const cur = S.vsel && d.variants.find((v) => v.name === S.vsel) ? S.vsel : (d.variants[0] && d.variants[0].name) || null; S.vsel = cur;
  const V = d.variants.find((v) => v.name === cur);
  $('#tab').innerHTML = `<div class="card"><h3 style="margin-top:0">Variants (reskins, events, A/B)</h3>
    <p class="small mute">A variant swaps images or sounds, patches config values and changes the video texts. The game itself is never changed: the PC serves the
    variant's files in front of the game's own when it records or packs.</p>
    <div class="row"><select id="vpick">${d.variants.map((v) => `<option ${v.name === cur ? 'selected' : ''}>${esc(v.name)}</option>`).join('') || '<option value="">(none yet)</option>'}</select>
    <input type="text" id="vnew" placeholder="new variant name" style="width:170px"><input type="text" id="vnote" placeholder="what it is (Christmas, blue hero...)" style="width:240px">
    <button id="vcreate">Create</button><label class="btn">Import skin<input type="file" id="vimp" accept=".json" hidden></label></div></div>
    ${V ? `<h2>${esc(V.name)} <span class="small mute">${esc(V.note || '')} · source ${esc(V.source)} · ${V.files.length} files swapped</span></h2>
    <div class="row"><button id="vmkp">Make playables of this variant</button><button id="vmkv">Make TikTok video of this variant</button><button id="vexp">Export skin</button><button id="vdel">Delete variant</button></div>
    <h3>Images the game really draws <span class="small mute">(click one to swap it)</span></h3>
    ${d.images.length ? `<div class="imgs">${d.images.map((im) => `<div class="img" data-path="${esc(im.path)}"><img loading="lazy" src="${fileUrl(V.thumbs[im.path] || im.thumb)}">${V.thumbs[im.path] ? '<span class="badge out sw">swapped</span>' : ''}<div>${esc(im.path.split('/').pop())}</div></div>`).join('')}</div>`
      : '<div class="note">Make playables of the base game once: its trace lists the images the play draws.</div>'}
    <div id="vimg"></div>
    <h3>Config patch</h3><p class="small mute">JSON: file path -> values to change, deep-merged into that file when the game loads it. Example: {"config/balance.json": {"hero": {"hp": 200}}}</p>
    <textarea id="vpatch"></textarea><button id="vpsave">Save patch</button>
    <h3>Video texts</h3><p class="small mute">JSON: shot -> {"hook": "...", "captions": [{"t0": 8, "t1": 12, "text": "..."}], "cta": "PLAY NOW"}</p>
    <textarea id="vtexts"></textarea><button id="vtsave">Save texts</button>` : ''}`;
  $('#vpick').addEventListener('change', (e) => { S.vsel = e.target.value; tabVariants(id, R, d); });
  $('#vcreate').addEventListener('click', async () => {
    const name = $('#vnew').value.trim(); if (!/^[\w-]{1,40}$/.test(name)) return toast('Name: letters, digits, - and _', true);
    const j = await job('variant', id, { action: 'create', name, note: $('#vnote').value.trim() }); const r = await waitJob(j);
    if (r.state !== 'done') return toast('Failed: ' + r.error, true); S.vsel = name; viewProject(id, 'variants');
  });
  $('#vimp').addEventListener('change', async (e) => {
    const f = e.target.files[0]; if (!f) return;
    const up = await upload(id, f); const j = await job('variant', id, { action: 'import', name: $('#vnew').value.trim() || '', upload: up });
    const r = await waitJob(j); if (r.state !== 'done') return toast('Import failed: ' + r.error, true); viewProject(id, 'variants');
  });
  if (!V) return;
  const raw = { patch: {}, texts: {} };
  $('#vpatch').value = JSON.stringify(V.patchData || {}, null, 1);
  $('#vtexts').value = JSON.stringify(V.textsData || d.videoTexts || {}, null, 1);
  $('#vmkp').addEventListener('click', () => job('playable', id, { nets: ['all'], variant: V.name }));
  $('#vmkv').addEventListener('click', () => job('video', id, { formats: ['tiktok'], only: (webSource(d).shots || []).slice(0, 2), variant: V.name, record: true }));
  $('#vexp').addEventListener('click', async () => { const j = await job('variant', id, { action: 'export', name: V.name }); const r = await waitJob(j); if (r.state === 'done') location.href = fileUrl(r.result.skin); else toast('Export failed: ' + r.error, true); });
  $('#vdel').addEventListener('click', async () => { if (!confirmTwice($('#vdel'))) return; const j = await job('variant', id, { action: 'delete', name: V.name }); await waitJob(j); S.vsel = null; viewProject(id, 'variants'); });
  $('#vpsave').addEventListener('click', async () => { let p; try { p = JSON.parse($('#vpatch').value || '{}'); } catch (e) { return toast('Patch is not JSON: ' + e.message, true); } await job('variant', id, { action: 'patch', name: V.name, patch: p }); });
  $('#vtsave').addEventListener('click', async () => { let t; try { t = JSON.parse($('#vtexts').value || '{}'); } catch (e) { return toast('Texts are not JSON: ' + e.message, true); } await job('variant', id, { action: 'texts', name: V.name, texts: t }); });
  $$('.img').forEach((el) => el.addEventListener('click', () => {
    $$('.img').forEach((x) => x.classList.remove('sel')); el.classList.add('sel');
    const p = el.dataset.path, swapped = !!V.thumbs[p];
    $('#vimg').innerHTML = `<div class="card" style="margin-top:10px"><b>${esc(p)}</b>${swapped ? ' <span class="badge out">swapped in this variant</span>' : ''}
      <div class="row" style="margin-top:8px"><label class="btn">Upload a replacement<input type="file" id="vup" accept="image/png,image/jpeg,image/webp" hidden></label>
      ${swapped ? '<button id="vunset">Back to the original</button>' : ''}</div>
      <div class="row" style="margin-top:8px"><input type="text" id="vprompt" placeholder="AI repaint: describe the new picture" style="flex:1;min-width:260px">
      <select id="vrecipe"><option>sprite</option><option>icon</option><option>backdrop_portrait</option><option>texture</option></select><button id="vgen">Repaint on the studio GPU</button></div>
      <p class="small mute">Replacements are resized to the original's size so the game lays them out the same way. Repaint runs TextToImage on the studio PC (a few minutes).</p></div>`;
    $('#vup').addEventListener('change', async (e) => { const f = e.target.files[0]; if (!f) return; const up = await upload(id, f); await job('variant', id, { action: 'setfile', name: V.name, path: p, upload: up }); });
    const un = $('#vunset'); un && un.addEventListener('click', () => job('variant', id, { action: 'unset', name: V.name, path: p }));
    $('#vgen').addEventListener('click', () => { const prompt = $('#vprompt').value.trim(); if (!prompt) return toast('Describe the picture', true); job('gen', id, { variant: V.name, path: p, prompt, recipe: $('#vrecipe').value }); });
  }));
}
function confirmTwice(btn) { if (btn.dataset.armed) return true; btn.dataset.armed = '1'; btn.textContent = 'Click again to delete'; setTimeout(() => { delete btn.dataset.armed; btn.textContent = 'Delete variant'; }, 4000); return false; }
async function upload(id, file) {
  const buf = new Uint8Array(await file.arrayBuffer()), CH = 1050000, n = Math.max(1, Math.ceil(buf.length / CH));
  const p = `up/${id}/${Date.now().toString(36)}_${file.name.replace(/[^\w.-]/g, '_')}`;
  for (let i = 0; i < n; i++) {
    let s = ''; const part = buf.subarray(i * CH, (i + 1) * CH); for (let k = 0; k < part.length; k += 8192) s += String.fromCharCode.apply(null, part.subarray(k, k + 8192));
    await api('POST', '/api/upload', { p, type: file.type || 'application/octet-stream', i, n, b64: btoa(s) });
  }
  return p;
}

function tabResults(id, R, d) {
  const outs = [...d.outputs.videos.flatMap((g) => g.items.map((v) => `video/${g.format}/${v.file}`)), ...d.outputs.playables.flatMap((g) => g.builds.map((b) => `playable/${g.tag}/${b.network}`))];
  const f2 = (x, k = 2) => (x == null ? '' : (+x).toFixed(k));
  $('#tab').innerHTML = `<p class="sub">Results you type in from the ad accounts. CTR, CPI and IPM are computed only from the numbers typed here.</p>
    <table><tr><th>Creative</th><th>Network</th><th>Impressions</th><th>Clicks</th><th>Installs</th><th>Spend $</th><th>CTR %</th><th>CPI $</th><th>IPM</th><th>Note</th><th>By</th><th></th></tr>
    ${R.results.map((r) => `<tr><td class="small">${esc(r.output)}</td><td>${esc(r.network)}</td><td>${r.impressions ?? ''}</td><td>${r.clicks ?? ''}</td><td>${r.installs ?? ''}</td><td>${f2(r.spend)}</td>
      <td><b>${f2(r.ctr)}</b></td><td><b>${f2(r.cpi)}</b></td><td><b>${f2(r.ipm, 1)}</b></td><td class="small">${esc(r.note)}</td><td class="small">${esc(r.author)}</td><td><button data-del="${r.id}">Delete</button></td></tr>`).join('') || '<tr><td colspan="12" class="empty">No results yet.</td></tr>'}
    <tr><td><select id="r_out">${outs.map((o) => `<option>${esc(o)}</option>`).join('') || '<option value="">(make a creative first)</option>'}</select></td><td><input type="text" id="r_net" placeholder="TikTok" style="width:90px"></td>
      ${['impressions', 'clicks', 'installs', 'spend'].map((k) => `<td><input type="number" id="r_${k}" min="0" step="any" style="width:90px"></td>`).join('')}<td colspan="3" class="small mute">computed</td>
      <td><input type="text" id="r_note" style="width:120px"></td><td colspan="2"><button class="primary" id="r_add">Add</button></td></tr></table>`;
  $('#r_add').addEventListener('click', async () => {
    const b = { project: id, output: $('#r_out').value, network: $('#r_net').value, note: $('#r_note').value, author: author() };
    for (const k of ['impressions', 'clicks', 'installs', 'spend']) b[k] = $('#r_' + k).value;
    if (!b.output) return toast('Pick a creative', true);
    await api('POST', '/api/results', b); viewProject(id, 'results');
  });
  $$('[data-del]').forEach((x) => x.addEventListener('click', async () => { await api('POST', '/api/results/delete', { id: +x.dataset.del }); viewProject(id, 'results'); }));
}
function tabJobs(id, R) { $('#tab').innerHTML = jobsTable(R.jobs); bindCancel($('#tab')); }

// ---------- router ----------
async function route(quiet) {
  const h = location.hash.replace(/^#\/?/, '').split('/');
  // a poll never wipes what someone is typing or watching (an open preview / a playing video)
  if (quiet && document.activeElement && /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) return;
  if (quiet && ($('#pframe') || $$('video').some((v) => !v.paused))) return;
  if (h[0] === 'p' && h[1]) return viewProject(decodeURIComponent(h[1]), h[2]);
  if (h[0] === 'jobs') return viewJobs();
  if (h[0] === 'new-idea') return quiet ? null : viewNewIdea();
  return viewProjects();
}
window.addEventListener('hashchange', () => route());
await loadState();
route();
window.__adPage = { S, route };   // for the page gate
