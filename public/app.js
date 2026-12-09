import { parseBrief, citationsToUrls } from '/brief.js';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const state = { day: null, items: [], filter: 'all', digest: null };

function getToken() {
  try { return localStorage.getItem('adminToken'); } catch { return null; }
}
function setToken(t) {
  try { localStorage.setItem('adminToken', t); } catch {}
}
async function ensureToken() {
  const saved = getToken();
  if (saved) return saved;
  return prompt('Admin token (the ADMIN_TOKEN secret you set on the Worker):') || null;
}

async function getJSON(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${r.status}`);
  return r.json();
}

function ago(iso) {
  if (!iso) return '';
  const m = Math.round((Date.now() - Date.parse(iso)) / 60000);
  if (m < 60) return `${Math.max(m, 1)}m ago`;
  if (m < 1440) return `${Math.round(m / 60)}h ago`;
  return `${Math.round(m / 1440)}d ago`;
}

async function share(title, text, url) {
  const payload = { title, text: url ? `${text}\n${url}` : text };
  try {
    if (navigator.share) return await navigator.share(payload);
    await navigator.clipboard.writeText(payload.text);
    status('Copied to clipboard – paste it anywhere.');
  } catch (e) {
    if (e.name !== 'AbortError') status('Could not share: ' + e.message);
  }
}

function status(msg) { $('#status').textContent = msg; }

// ---- Brief ------------------------------------------------------------------

function renderBrief() {
  const el = $('#brief');
  const d = state.digest;
  if (!d) {
    el.innerHTML = `<div class="empty">No brief yet.<br>The first one arrives tomorrow morning, or fetch now.
      <br><button class="btn" id="first-run">Fetch news now</button></div>`;
    $('#first-run').onclick = runAll;
    return;
  }
  const byId = new Map(state.items.map((it) => [it.id, it]));
  const bullet = (l) => {
    const it = l.id === null ? null : byId.get(l.id);
    if (!it) return `<li>${esc(l.text)}</li>`;
    const sev = it.severity ? `<span class="chip sev-${esc(it.severity)}">${esc(it.severity)}</span> ` : '';
    return `<li><a class="cite-link" href="${esc(it.url)}" target="_blank" rel="noopener">${esc(l.text)}</a>
      <span class="cite">${sev}${esc(it.source)}</span></li>`;
  };
  const sections = parseBrief(d.body);
  el.innerHTML = `<p class="meta">${esc(d.day)} · ${d.item_count} stories · updated ${esc(ago(d.created_at))}
      <button class="share" id="share-brief">Share</button></p>` +
    sections.map((s) => {
      const calm = s.title === 'ACT NOW' && s.lines.length === 1 && /nothing urgent/i.test(s.lines[0].text);
      const cls = s.title === 'ACT NOW' ? (calm ? 'act calm' : 'act') : 'know';
      const body = calm ? `<p style="margin:0">Nothing urgent today.</p>`
        : `<ul>${s.lines.map(bullet).join('')}</ul>`;
      return `<div class="card brief ${cls}"><h2>${esc(s.title)}</h2>${body}</div>`;
    }).join('');
  $('#share-brief').onclick = () => share(
    `Security brief ${d.day}`,
    citationsToUrls(d.body, new Map(state.items.map((it) => [it.id, it.url]))),
    location.origin);
}

// ---- News list ----------------------------------------------------------------

function filtered() {
  const f = state.filter;
  return state.items.filter((it) =>
    f === 'all' ? true :
    f === 'watch' ? !!it.watch_hit :
    f === 'urgent' ? ['critical', 'high'].includes(it.severity) :
    f === 'kev' ? it.source === 'CISA KEV' : true);
}

function renderList() {
  const rank = { critical: 0, high: 1, medium: 2, low: 3, info: 4 };
  const items = filtered().sort((a, b) =>
    (b.watch_hit ? 1 : 0) - (a.watch_hit ? 1 : 0) ||
    (rank[a.severity] ?? 5) - (rank[b.severity] ?? 5) ||
    String(b.published).localeCompare(String(a.published)));
  $('#count').textContent = state.items.length || '';
  $('#list').innerHTML = items.length ? items.map((it) => `
    <li class="item">
      <a class="title" href="${esc(it.url)}" target="_blank" rel="noopener">${esc(it.title)}</a>
      ${it.summary ? `<p>${esc(it.summary)}</p>` : '<p><i>Summary pending…</i></p>'}
      <div class="row">
        ${it.severity ? `<span class="chip sev-${esc(it.severity)}">${esc(it.severity)}</span>` : ''}
        ${it.watch_hit ? `<span class="chip watch">⚑ ${esc(it.watch_hit)}</span>` : ''}
        <span>${esc(it.source)} · ${esc(ago(it.published))}</span>
        ${(it.tags || '').split(',').filter(Boolean).map((t) => `<span class="tag">#${esc(t)}</span>`).join(' ')}
        <button class="share" data-id="${it.id}">Share</button>
      </div>
    </li>`).join('') : '<li class="empty">Nothing here.</li>';
}

$('#list').addEventListener('click', (e) => {
  const b = e.target.closest('.share');
  if (!b) return;
  const it = state.items.find((x) => String(x.id) === b.dataset.id);
  if (it) share(it.title, `${it.title}\n\n${it.summary || ''}`, it.url);
});

document.querySelectorAll('.filters button').forEach((b) => b.onclick = () => {
  state.filter = b.dataset.f;
  document.querySelectorAll('.filters button').forEach((x) => x.setAttribute('aria-pressed', x === b));
  renderList();
});

document.querySelectorAll('.tabs button').forEach((b) => b.onclick = () => {
  document.querySelectorAll('.tabs button').forEach((x) => x.setAttribute('aria-selected', x === b));
  $('#brief').hidden = b.dataset.tab !== 'brief';
  $('#news').hidden = b.dataset.tab !== 'news';
});

// ---- Loading ------------------------------------------------------------------

async function load(day) {
  status('Loading…');
  try {
    const q = day ? `?day=${day}` : '';
    const [d, list] = await Promise.all([getJSON('/api/digest' + q), getJSON('/api/items' + q)]);
    state.digest = d.digest;
    state.items = list.items;
    state.day = d.digest?.day || null;
    const sel = $('#day');
    sel.innerHTML = d.days.length
      ? d.days.map((x) => `<option value="${x.day}">${x.day}</option>`).join('')
      : '<option>Today</option>';
    if (state.day) sel.value = state.day;
    $('#subtitle').textContent = d.watch?.length ? `Watching: ${d.watch.join(', ')}` : 'Security brief';
    renderBrief();
    renderList();
    status(navigator.onLine ? '' : 'Offline – showing saved copy.');
  } catch (e) {
    status('Could not load: ' + e.message);
  }
}

$('#day').onchange = (e) => load(e.target.value);

async function runAll() {
  const token = await ensureToken();
  if (!token) return;
  const btn = $('#refresh');
  const bar = $('#progress');
  btn.classList.add('spin'); btn.disabled = true; bar.hidden = false;
  try {
    let step = 0, total = 1;
    while (step !== null) {
      bar.querySelector('div').style.width = `${(step / total) * 100}%`;
      bar.querySelector('span').textContent = `Step ${step + 1}…`;
      const r = await fetch(`/api/run?step=${step}`, { method: 'POST', headers: { authorization: `Bearer ${token}` } });
      if (r.status === 401) { setToken(''); throw new Error('wrong token'); }
      if (!r.ok) throw new Error(`step ${step}: HTTP ${r.status}`);
      const j = await r.json();
      setToken(token);
      total = j.total;
      bar.querySelector('span').textContent = j.source
        ? `${j.source}: ${j.added} found, ${j.summarized} summarized${j.error ? ' (feed error)' : ''}`
        : 'Writing brief…';
      step = j.next;
    }
    await load();
  } catch (e) {
    status('Refresh failed: ' + e.message);
  } finally {
    btn.classList.remove('spin'); btn.disabled = false; bar.hidden = true;
  }
}
$('#refresh').onclick = runAll;

// ---- My stack (Watch list editor) ---------------------------------------------

const stackDlg = $('#stack');

function stackRow(name = '', aliases = '') {
  const row = document.createElement('div');
  row.className = 'stack-row';
  const n = document.createElement('input');
  n.placeholder = 'Name, e.g. Render'; n.value = name; n.maxLength = 40; n.setAttribute('aria-label', 'Name');
  const a = document.createElement('input');
  a.placeholder = 'Match phrases, comma separated'; a.value = aliases; a.setAttribute('aria-label', 'Match phrases');
  const x = document.createElement('button');
  x.type = 'button'; x.className = 'btn-ghost'; x.textContent = 'Remove'; x.onclick = () => row.remove();
  row.append(n, a, x);
  return row;
}

$('#stack-btn').onclick = async () => {
  try {
    const { entries } = await getJSON('/api/watch');
    $('#stack-rows').replaceChildren(...entries.map((e) => stackRow(e.name, e.aliases.join(', '))));
    $('#stack-error').hidden = true;
    stackDlg.showModal();
  } catch (e) {
    status('Could not load your stack: ' + e.message);
  }
};
$('#stack-add').onclick = () => $('#stack-rows').append(stackRow());
$('#stack-cancel').onclick = () => stackDlg.close();

$('#stack-form').onsubmit = async (e) => {
  e.preventDefault();
  const err = $('#stack-error');
  const fail = (msg) => { err.textContent = msg; err.hidden = false; };
  const token = await ensureToken();
  if (!token) return;
  const entries = [...document.querySelectorAll('.stack-row')]
    .map((row) => { const [n, a] = row.querySelectorAll('input'); return { name: n.value, aliases: a.value }; })
    .filter((en) => en.name.trim() || en.aliases.trim());
  const r = await fetch('/api/watch', {
    method: 'PUT',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
    body: JSON.stringify({ entries }),
  });
  const j = await r.json().catch(() => ({}));
  if (r.status === 401) { setToken(''); return fail('Wrong admin token. Try again.'); }
  if (!r.ok) return fail(j.error || `HTTP ${r.status}`);
  setToken(token);
  stackDlg.close();
  await load(state.day);
};

if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
load();
