import { parseBrief, citationsToUrls } from '../shared/brief.ts';

// ---- API shapes (ticket #12 moves these to shared code) ---------------------------

interface Item {
  id: number;
  url: string;
  title: string;
  source: string;
  published: string | null;
  summary: string | null;
  severity: string | null;
  tags: string | null;
  watch_hit: string | null;
}
interface Digest { day: string; body: string; item_count: number; created_at: string }
interface DigestReply { digest: Digest | null; days: { day: string; item_count: number }[]; watch: string[] }
interface ItemsReply { items: Item[] }
interface WatchEntry { id: number | null; name: string; aliases: string[] }
interface RunReply {
  total: number;
  next: number | null;
  source?: string;
  added?: number;
  summarized?: number;
  error?: string | null;
}
interface ApiError { error?: string }

type Filter = 'all' | 'watch' | 'urgent' | 'kev';
const isFilter = (v: string | undefined): v is Filter =>
  v === 'all' || v === 'watch' || v === 'urgent' || v === 'kev';

// ---- Small helpers ----------------------------------------------------------------

function $<T extends HTMLElement = HTMLElement>(selector: string, root: ParentNode = document): T {
  const el = root.querySelector<T>(selector);
  if (!el) throw new Error(`missing element ${selector}`);
  return el;
}

const HTML_ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (s: unknown): string => String(s ?? '').replace(/[&<>"']/g, (c) => HTML_ESCAPES[c] ?? c);

const state: { day: string | null; items: Item[]; filter: Filter; digest: Digest | null } = {
  day: null, items: [], filter: 'all', digest: null,
};

function getToken(): string | null {
  try { return localStorage.getItem('adminToken'); } catch { return null; }
}
function setToken(t: string): void {
  try { localStorage.setItem('adminToken', t); } catch { /* storage unavailable */ }
}
async function ensureToken(): Promise<string | null> {
  const saved = getToken();
  if (saved) return saved;
  return prompt('Admin token (the ADMIN_TOKEN secret you set on the Worker):') || null;
}

async function getJSON<T>(url: string): Promise<T> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${r.status}`);
  return (await r.json()) as T;
}

const errorMessage = (e: unknown): string => (e instanceof Error ? e.message : String(e));

function ago(iso: string | null): string {
  if (!iso) return '';
  const m = Math.round((Date.now() - Date.parse(iso)) / 60000);
  if (m < 60) return `${Math.max(m, 1)}m ago`;
  if (m < 1440) return `${Math.round(m / 60)}h ago`;
  return `${Math.round(m / 1440)}d ago`;
}

function status(msg: string): void { $('#status').textContent = msg; }

async function share(title: string, text: string, url?: string): Promise<void> {
  const payload = { title, text: url ? `${text}\n${url}` : text };
  try {
    if (navigator.share) return await navigator.share(payload);
    await navigator.clipboard.writeText(payload.text);
    status('Copied to clipboard – paste it anywhere.');
  } catch (e) {
    if (!(e instanceof Error && e.name === 'AbortError')) status('Could not share: ' + errorMessage(e));
  }
}

// ---- Brief ------------------------------------------------------------------

function renderBrief(): void {
  const el = $('#brief');
  const d = state.digest;
  if (!d) {
    el.innerHTML = `<div class="empty">No brief yet.<br>The first one arrives tomorrow morning, or fetch now.
      <br><button class="btn" id="first-run">Fetch news now</button></div>`;
    $('#first-run').onclick = () => { void runAll(); };
    return;
  }
  const byId = new Map(state.items.map((it) => [it.id, it]));
  const bullet = (l: { text: string; id: number | null }): string => {
    const it = l.id === null ? undefined : byId.get(l.id);
    if (!it) return `<li>${esc(l.text)}</li>`;
    const sev = it.severity ? `<span class="chip sev-${esc(it.severity)}">${esc(it.severity)}</span> ` : '';
    return `<li><a class="cite-link" href="${esc(it.url)}" target="_blank" rel="noopener">${esc(l.text)}</a>
      <span class="cite">${sev}${esc(it.source)}</span></li>`;
  };
  const sections = parseBrief(d.body);
  el.innerHTML = `<p class="meta">${esc(d.day)} · ${d.item_count} stories · updated ${esc(ago(d.created_at))}
      <button class="share" id="share-brief">Share</button></p>` +
    sections.map((s) => {
      const calm = s.title === 'ACT NOW' && s.lines.length === 1 && /nothing urgent/i.test(s.lines[0]?.text ?? '');
      const cls = s.title === 'ACT NOW' ? (calm ? 'act calm' : 'act') : 'know';
      const body = calm ? `<p style="margin:0">Nothing urgent today.</p>`
        : `<ul>${s.lines.map(bullet).join('')}</ul>`;
      return `<div class="card brief ${cls}"><h2>${esc(s.title)}</h2>${body}</div>`;
    }).join('');
  $('#share-brief').onclick = () => {
    void share(
      `Security brief ${d.day}`,
      citationsToUrls(d.body, new Map(state.items.map((it) => [it.id, it.url]))),
      location.origin);
  };
}

// ---- News list ----------------------------------------------------------------

function filtered(): Item[] {
  const f = state.filter;
  return state.items.filter((it) =>
    f === 'all' ? true :
    f === 'watch' ? !!it.watch_hit :
    f === 'urgent' ? it.severity === 'critical' || it.severity === 'high' :
    it.source === 'CISA KEV');
}

const SEVERITY_RANK: Record<string, number> = { critical: 0, high: 1, medium: 2, low: 3, info: 4 };

function renderList(): void {
  const rank = (it: Item): number => SEVERITY_RANK[it.severity ?? ''] ?? 5;
  const items = filtered().sort((a, b) =>
    (b.watch_hit ? 1 : 0) - (a.watch_hit ? 1 : 0) ||
    rank(a) - rank(b) ||
    String(b.published).localeCompare(String(a.published)));
  $('#count').textContent = state.items.length ? String(state.items.length) : '';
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
  const target = e.target;
  const b = target instanceof Element ? target.closest<HTMLElement>('.share') : null;
  if (!b) return;
  const it = state.items.find((x) => String(x.id) === b.dataset.id);
  if (it) void share(it.title, `${it.title}\n\n${it.summary || ''}`, it.url);
});

document.querySelectorAll<HTMLButtonElement>('.filters button').forEach((b) => {
  b.onclick = () => {
    const f = b.dataset.f;
    if (!isFilter(f)) return;
    state.filter = f;
    document.querySelectorAll('.filters button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    renderList();
  };
});

document.querySelectorAll<HTMLButtonElement>('.tabs button').forEach((b) => {
  b.onclick = () => {
    document.querySelectorAll('.tabs button').forEach((x) => x.setAttribute('aria-selected', String(x === b)));
    $('#brief').hidden = b.dataset.tab !== 'brief';
    $('#news').hidden = b.dataset.tab !== 'news';
  };
});

// ---- Loading ------------------------------------------------------------------

async function load(day?: string | null): Promise<void> {
  status('Loading…');
  try {
    const q = day ? `?day=${day}` : '';
    const [d, list] = await Promise.all([
      getJSON<DigestReply>('/api/digest' + q),
      getJSON<ItemsReply>('/api/items' + q),
    ]);
    state.digest = d.digest;
    state.items = list.items;
    state.day = d.digest?.day || null;
    const sel = $<HTMLSelectElement>('#day');
    sel.innerHTML = d.days.length
      ? d.days.map((x) => `<option value="${x.day}">${x.day}</option>`).join('')
      : '<option>Today</option>';
    if (state.day) sel.value = state.day;
    $('#subtitle').textContent = d.watch?.length ? `Watching: ${d.watch.join(', ')}` : 'Security brief';
    renderBrief();
    renderList();
    status(navigator.onLine ? '' : 'Offline – showing saved copy.');
  } catch (e) {
    status('Could not load: ' + errorMessage(e));
  }
}

$<HTMLSelectElement>('#day').onchange = (e) => {
  if (e.target instanceof HTMLSelectElement) void load(e.target.value);
};

async function runAll(): Promise<void> {
  const token = await ensureToken();
  if (!token) return;
  const btn = $<HTMLButtonElement>('#refresh');
  const bar = $('#progress');
  const fill = $('div', bar);
  const label = $('span', bar);
  btn.classList.add('spin'); btn.disabled = true; bar.hidden = false;
  try {
    let step: number | null = 0;
    let total = 1;
    while (step !== null) {
      fill.style.width = `${(step / total) * 100}%`;
      label.textContent = `Step ${step + 1}…`;
      const r = await fetch(`/api/run?step=${step}`, { method: 'POST', headers: { authorization: `Bearer ${token}` } });
      if (r.status === 401) { setToken(''); throw new Error('wrong token'); }
      if (!r.ok) throw new Error(`step ${step}: HTTP ${r.status}`);
      const j = (await r.json()) as RunReply;
      setToken(token);
      total = j.total;
      label.textContent = j.source
        ? `${j.source}: ${j.added} found, ${j.summarized} summarized${j.error ? ' (feed error)' : ''}`
        : 'Writing brief…';
      step = j.next;
    }
    await load();
  } catch (e) {
    status('Refresh failed: ' + errorMessage(e));
  } finally {
    btn.classList.remove('spin'); btn.disabled = false; bar.hidden = true;
  }
}
$('#refresh').onclick = () => { void runAll(); };

// ---- My stack (Watch list editor) ---------------------------------------------

const stackDlg = $<HTMLDialogElement>('#stack');

function stackRow(name = '', aliases = ''): HTMLDivElement {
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
    const { entries } = await getJSON<{ entries: WatchEntry[] }>('/api/watch');
    $('#stack-rows').replaceChildren(...entries.map((e) => stackRow(e.name, e.aliases.join(', '))));
    $('#stack-error').hidden = true;
    stackDlg.showModal();
  } catch (e) {
    status('Could not load your stack: ' + errorMessage(e));
  }
};
$('#stack-add').onclick = () => $('#stack-rows').append(stackRow());
$('#stack-cancel').onclick = () => stackDlg.close();

$<HTMLFormElement>('#stack-form').onsubmit = async (e) => {
  e.preventDefault();
  const err = $('#stack-error');
  const fail = (msg: string): void => { err.textContent = msg; err.hidden = false; };
  const token = await ensureToken();
  if (!token) return;
  const entries = [...document.querySelectorAll('.stack-row')]
    .map((row) => {
      const [n, a] = row.querySelectorAll('input');
      return { name: n?.value ?? '', aliases: a?.value ?? '' };
    })
    .filter((en) => en.name.trim() || en.aliases.trim());
  const r = await fetch('/api/watch', {
    method: 'PUT',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
    body: JSON.stringify({ entries }),
  });
  const j = (await r.json().catch(() => ({}))) as ApiError;
  if (r.status === 401) { setToken(''); return fail('Wrong admin token. Try again.'); }
  if (!r.ok) return fail(j.error || `HTTP ${r.status}`);
  setToken(token);
  stackDlg.close();
  await load(state.day);
};

if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => { /* offline support is optional */ });
void load();
