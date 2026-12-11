import { parseBrief, citationsToUrls } from '../shared/brief.ts';
import { rankOf } from '../shared/rank.ts';
import { errorMessage } from '../shared/util.ts';
import type {
  Article, Brief, BriefSectionData, DigestReply, ItemsReply, PhaseReport, TopicConfig, TopicDraft, TopicsReply,
  TopicsSaveRequest, ApiError,
} from '../shared/types.ts';

type Filter = 'all' | 'watch' | 'urgent';
const isFilter = (v: string | undefined): v is Filter => v === 'all' || v === 'watch' || v === 'urgent';

// ---- Small helpers ----------------------------------------------------------------

function $<T extends HTMLElement = HTMLElement>(selector: string, root: ParentNode = document): T {
  const el = root.querySelector<T>(selector);
  if (!el) throw new Error(`missing element ${selector}`);
  return el;
}

const HTML_ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (s: unknown): string => String(s ?? '').replace(/[&<>"']/g, (c) => HTML_ESCAPES[c] ?? c);

const state: {
  day: string | null; items: Article[]; filter: Filter; topic: number | null;
  digest: Brief | null; sections: BriefSectionData[]; topics: TopicConfig[];
} = { day: null, items: [], filter: 'all', topic: null, digest: null, sections: [], topics: [] };

const TOPIC_KEY = 'instanews.topic';
function savedTopic(): number | null {
  try { const v = localStorage.getItem(TOPIC_KEY); return v && /^\d+$/.test(v) ? Number(v) : null; } catch { return null; }
}
function saveTopic(id: number | null): void {
  try { if (id === null) localStorage.removeItem(TOPIC_KEY); else localStorage.setItem(TOPIC_KEY, String(id)); } catch { /* storage unavailable */ }
}
state.topic = savedTopic();

/** A label's chip colour: Security's labels have their own, the other Topics' map onto them. */
function labelClass(label: string): string {
  const map: Record<string, string> = { 'must-read': 'high', 'good-to-know': 'low', skip: 'info' };
  return `sev-${map[label] ?? label}`;
}

function getToken(): string | null {
  try { return localStorage.getItem('adminToken'); } catch { return null; }
}
function setToken(t: string): void {
  try { localStorage.setItem('adminToken', t); } catch { /* storage unavailable */ }
}
/** Asks for the admin token in a small sheet (not the browser's plain popup). Resolves null if cancelled. */
function askToken(): Promise<string | null> {
  return new Promise((resolve) => {
    const dlg = $<HTMLDialogElement>('#token-dlg');
    const input = $<HTMLInputElement>('#token-input');
    const err = $('#token-error');
    const show = $<HTMLButtonElement>('#token-show');
    input.value = ''; input.type = 'password'; show.textContent = 'Show'; show.setAttribute('aria-pressed', 'false'); err.hidden = true;
    let settled = false;
    const finish = (v: string | null): void => {
      if (settled) return;
      settled = true;
      dlg.close();
      resolve(v);
    };
    show.onclick = () => {
      const reveal = input.type === 'password';
      input.type = reveal ? 'text' : 'password';
      show.textContent = reveal ? 'Hide' : 'Show';
      show.setAttribute('aria-pressed', String(reveal));
    };
    $<HTMLFormElement>('#token-form').onsubmit = (e) => {
      e.preventDefault();
      const v = input.value.trim();
      if (!v) { err.textContent = 'Type the token first.'; err.hidden = false; input.focus(); return; }
      finish(v);
    };
    $('#token-cancel').onclick = () => finish(null);
    dlg.oncancel = () => finish(null);
    dlg.showModal();
    input.focus();
  });
}

async function ensureToken(): Promise<string | null> {
  return getToken() || askToken();
}

let toastTimer = 0;
/** A short message above the bottom bar that goes away by itself. */
function toast(msg: string, ms = 5000): void {
  const el = $('#toast');
  el.textContent = msg;
  el.hidden = false;
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => { el.hidden = true; }, ms);
}

async function getJSON<T>(url: string): Promise<T> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${r.status}`);
  return (await r.json()) as T;
}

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

// ---- Days -------------------------------------------------------------------------

const two = (n: number): string => String(n).padStart(2, '0');
const dayKey = (d: Date): string => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;

/** "Today", "Yesterday", or "Wed 9 Dec" for a YYYY-MM-DD day in the phone's own time zone. */
function dayLabel(key: string): string {
  const now = new Date();
  if (key === dayKey(now)) return 'Today';
  const y = new Date(now); y.setDate(y.getDate() - 1);
  if (key === dayKey(y)) return 'Yesterday';
  const d = new Date(`${key}T12:00:00`);
  return Number.isNaN(d.getTime()) ? key : d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
}

// ---- Topic strip ----------------------------------------------------------------

function renderTopicBar(): void {
  const chip = (id: number | null, label: string): string =>
    `<button data-t="${id ?? ''}" aria-pressed="${state.topic === id}">${esc(label)}</button>`;
  $('#topicbar').innerHTML = state.topics.length > 1
    ? chip(null, 'All') + state.topics.map((t) => chip(t.id, t.name)).join('')
    : '';
}

$('#topicbar').addEventListener('click', (e) => {
  const target = e.target;
  const b = target instanceof Element ? target.closest<HTMLButtonElement>('button') : null;
  if (!b) return;
  state.topic = b.dataset.t ? Number(b.dataset.t) : null;
  saveTopic(state.topic);
  renderTopicBar();
  renderBrief();
  renderList();
  window.scrollTo(0, 0);
});

// ---- Brief ------------------------------------------------------------------

function renderBrief(): void {
  const el = $('#brief');
  const d = state.digest;
  if (!d) {
    el.innerHTML = `<div class="empty"><p class="empty-title">No brief yet</p>
      <p>The first one arrives tomorrow morning. You can fetch the news now.</p>
      <button class="btn" id="first-run">Fetch news now</button></div>`;
    $('#first-run').onclick = () => { void runAll(); };
    return;
  }
  const byId = new Map(state.items.map((it) => [it.id, it]));
  const bullet = (l: { text: string; id: number | null }): string => {
    const it = l.id === null ? undefined : byId.get(l.id);
    if (!it) return `<li>${esc(l.text)}</li>`;
    const sev = it.severity ? `<span class="chip ${labelClass(it.severity)}">${esc(it.severity)}</span>` : '';
    const watch = it.watch_hit ? `<span class="chip watch">⚑ ${esc(it.watch_hit)}</span>` : '';
    const also = it.also_in ? `<span class="also">also in ${esc(it.also_in.split(',').join(', '))}</span>` : '';
    return `<li><a class="cite-link" href="${esc(it.url)}" target="_blank" rel="noopener">${esc(l.text)}</a>
      <span class="cite">${sev}${watch}<span>${esc(it.source)}</span>${also}</span></li>`;
  };
  const section = (sec: BriefSectionData): string =>
    `<section><h3 class="topic-title">${esc(sec.topic.name)}</h3>` + parseBrief(sec.body).map((s) => {
      const calm = s.title === 'ACT NOW' && s.lines.length === 1 && /nothing urgent/i.test(s.lines[0]?.text ?? '');
      const cls = s.title === 'ACT NOW' ? (calm ? 'act calm' : 'act') : 'know';
      const label = s.title === 'ACT NOW' ? 'Act now' : s.title === 'WORTH KNOWING' ? 'Worth knowing' : s.title;
      const body = calm ? `<p class="calm-text">✓ Nothing urgent today.</p>`
        : `<ul>${s.lines.map(bullet).join('')}</ul>`;
      return `<div class="card brief ${cls}"><h4 class="card-label">${esc(label)}</h4>${body}</div>`;
    }).join('') + '</section>';
  const shown = state.sections.filter((s) => state.topic === null || s.topic.id === state.topic);
  const count = shown.reduce((n, s) => n + s.item_count, 0);
  el.innerHTML = `<div class="page-head"><h2 class="page-title">${esc(dayLabel(d.day))}</h2>
      <p class="meta">${count} stories · updated ${esc(ago(d.created_at))}
      <button class="share" id="share-brief">Share</button></p></div>` +
    (d.status ? `<p class="status-line" role="status">⚠ ${esc(d.status)}</p>` : '') +
    (shown.length ? shown.map(section).join('') : '<p class="empty">Nothing from this topic in this Brief.</p>');
  $('#share-brief').onclick = () => {
    const urls = new Map(state.items.map((it) => [it.id, it.url]));
    void share(
      `Brief ${d.day}`,
      shown.map((s) => `${s.topic.name}\n${citationsToUrls(s.body, urls)}`).join('\n\n'),
      location.origin);
  };
}

// ---- News list ----------------------------------------------------------------

function filtered(): Article[] {
  const f = state.filter;
  return state.items.filter((it) =>
    (state.topic === null || it.topic_id === state.topic) &&
    (f === 'all' ? true : f === 'watch' ? !!it.watch_hit : rankOf(it.severity) <= 1));
}

function renderFilters(): void {
  const chip = (f: Filter, label: string): string =>
    `<button data-f="${f}" aria-pressed="${state.filter === f}">${esc(label)}</button>`;
  $('#filters').innerHTML = chip('all', 'All') + chip('watch', 'Watch list') + chip('urgent', 'Urgent');
}

$('#filters').addEventListener('click', (e) => {
  const target = e.target;
  const b = target instanceof Element ? target.closest<HTMLButtonElement>('button') : null;
  const f = b?.dataset.f;
  if (!isFilter(f)) return;
  state.filter = f;
  renderFilters();
  renderList();
});

const articleDay = (it: Article): string => {
  const t = it.published ? new Date(it.published) : null;
  return t && !Number.isNaN(t.getTime()) ? dayKey(t) : '';
};

function renderList(): void {
  const items = filtered();
  $('#count').textContent = state.items.length ? String(state.items.length) : '';
  if (!items.length) { $('#list').innerHTML = '<li class="empty">Nothing here.</li>'; return; }
  const groups = new Map<string, Article[]>();
  for (const it of items) groups.set(articleDay(it), [...(groups.get(articleDay(it)) ?? []), it]);
  const keys = [...groups.keys()].sort((a, b) => (a === '' ? 1 : b === '' ? -1 : b.localeCompare(a)));
  $('#list').innerHTML = keys.map((k) => {
    const rows = (groups.get(k) ?? []).sort((a, b) =>
      (b.watch_hit ? 1 : 0) - (a.watch_hit ? 1 : 0) ||
      rankOf(a.severity) - rankOf(b.severity) ||
      String(b.published).localeCompare(String(a.published)));
    return `<li class="group-head">${esc(k ? dayLabel(k) : 'Earlier')}</li>` + rows.map((it) => `
    <li class="item">
      <a class="title" href="${esc(it.url)}" target="_blank" rel="noopener">${esc(it.title)}</a>
      ${it.summary ? `<p class="sum" title="Tap to read more">${esc(it.summary)}</p>` : '<p class="sum"><i>Summary pending…</i></p>'}
      <div class="row">
        ${it.severity ? `<span class="chip ${labelClass(it.severity)}">${esc(it.severity)}</span>` : ''}
        ${it.watch_hit ? `<span class="chip watch">⚑ ${esc(it.watch_hit)}</span>` : ''}
        <span>${esc(it.source)} · ${esc(ago(it.published))}</span>
        ${it.also_in ? `<span class="also">also in ${esc(it.also_in.split(',').join(', '))}</span>` : ''}
        <button class="share" data-id="${it.id}">Share</button>
      </div>
    </li>`).join('');
  }).join('');
}

$('#list').addEventListener('click', (e) => {
  const target = e.target;
  if (!(target instanceof Element)) return;
  const sum = target.closest<HTMLElement>('.sum');
  if (sum) { sum.classList.toggle('open'); return; }
  const b = target.closest<HTMLElement>('.share');
  if (!b) return;
  const it = state.items.find((x) => String(x.id) === b.dataset.id);
  if (it) void share(it.title, `${it.title}\n\n${it.summary || ''}`, it.url);
});

document.querySelectorAll<HTMLButtonElement>('.nav button[data-tab]').forEach((b) => {
  b.onclick = () => {
    document.querySelectorAll('.nav button[data-tab]').forEach((x) => {
      if (x === b) x.setAttribute('aria-current', 'page'); else x.removeAttribute('aria-current');
    });
    $('#brief').hidden = b.dataset.tab !== 'brief';
    $('#news').hidden = b.dataset.tab !== 'news';
    window.scrollTo(0, 0);
  };
});

// ---- Loading ------------------------------------------------------------------

async function load(day?: string | null): Promise<void> {
  status('Loading…');
  try {
    const q = day ? `?day=${day}` : '';
    const [d, list, topics] = await Promise.all([
      getJSON<DigestReply>('/api/digest' + q),
      getJSON<ItemsReply>('/api/items' + q),
      getJSON<TopicsReply>('/api/topics'),
    ]);
    state.digest = d.digest;
    state.sections = d.sections;
    state.items = list.items;
    state.topics = topics.topics;
    state.day = d.digest?.day || null;
    const sel = $<HTMLSelectElement>('#day');
    sel.innerHTML = d.days.length
      ? d.days.map((x) => `<option value="${x.day}">${esc(dayLabel(x.day))}</option>`).join('')
      : '<option>Today</option>';
    if (state.day) sel.value = state.day;
    $('#subtitle').textContent = state.topics.length ? state.topics.map((t) => t.name).join(' · ') : 'Morning brief';
    if (state.topic !== null && !state.topics.some((t) => t.id === state.topic)) { state.topic = null; saveTopic(null); }
    renderTopicBar();
    renderFilters();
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
  const call = async (query: string): Promise<PhaseReport> => {
    const r = await fetch(`/api/run?${query}`, { method: 'POST', headers: { authorization: `Bearer ${token}` } });
    if (r.status === 401) { setToken(''); throw new Error('wrong token'); }
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    setToken(token);
    return (await r.json()) as PhaseReport;
  };
  try {
    let j = await call('phase=collect&reset=1');
    const total = j.remaining + 1;
    for (;;) {
      fill.style.width = `${((total - j.remaining) / total) * 100}%`;
      label.textContent = j.source
        ? `${j.topic ?? ''} · ${j.source}: ${j.added ?? 0} new${j.error ? ' (feed error)' : ''}`
        : 'Collected';
      if (j.remaining <= 0 || !j.source) break;
      j = await call('phase=collect');
    }
    label.textContent = 'Writing brief…';
    await call('phase=digest');
    await load();
    toast(state.digest
      ? `Updated · ${state.digest.item_count} stories${state.digest.status ? ` · ${state.digest.status}` : ''}`
      : 'Updated');
  } catch (e) {
    toast('Refresh failed: ' + errorMessage(e), 8000);
  } finally {
    btn.classList.remove('spin'); btn.disabled = false; bar.hidden = true;
  }
}
$('#refresh').onclick = () => { void runAll(); };

// ---- Topics editor ------------------------------------------------------------

const topicsDlg = $<HTMLDialogElement>('#topics');

const lines = (s: string): string[] => s.split('\n').map((l) => l.trim()).filter(Boolean);

function parseFeedLine(line: string): TopicDraft['sources'][number] {
  const bar = line.indexOf('|');
  return bar < 0 ? { name: '', url: line } : { name: line.slice(0, bar).trim(), url: line.slice(bar + 1).trim() };
}

function parseWatchLine(line: string): TopicDraft['watch'][number] {
  const eq = line.indexOf('=');
  return eq < 0 ? { name: line, aliases: line } : { name: line.slice(0, eq).trim(), aliases: line.slice(eq + 1).trim() };
}

function field(label: string, control: HTMLInputElement | HTMLTextAreaElement): HTMLLabelElement {
  const l = document.createElement('label');
  l.append(label, control);
  return l;
}

function topicBlock(t: TopicConfig | null): HTMLElement {
  const box = document.createElement('div');
  box.className = 'topic-edit';
  if (t) box.dataset.id = String(t.id);
  const name = document.createElement('input');
  name.name = 'name'; name.value = t?.name ?? ''; name.maxLength = 40; name.placeholder = 'Topic name, e.g. AI';
  const focus = document.createElement('input');
  focus.name = 'focus'; focus.value = t?.focus ?? ''; focus.maxLength = 200;
  focus.placeholder = 'What matters to you in this Topic?';
  const feeds = document.createElement('textarea');
  feeds.name = 'feeds'; feeds.spellcheck = false; feeds.setAttribute('autocapitalize', 'off'); feeds.placeholder = 'The Hacker News | https://example.com/feed';
  feeds.value = (t?.sources ?? []).filter((x) => x.kind === 'rss').map((x) => `${x.name} | ${x.url}`).join('\n');
  const watch = document.createElement('textarea');
  watch.name = 'watch'; watch.spellcheck = false; watch.placeholder = 'Render = render.com, render hosting';
  watch.value = (t?.watch ?? []).map((w) => `${w.name} = ${w.aliases.join(', ')}`).join('\n');
  box.append(field('Topic', name), field('Focus', focus), field('Feeds', feeds), field('Watch list', watch));
  if (t?.sources.some((x) => x.kind === 'cisa')) {
    const note = document.createElement('p');
    note.className = 'note'; note.textContent = 'CISA exploited vulnerabilities are always included.';
    box.append(note);
  }
  for (const x of (t?.sources ?? []).filter((y) => y.fail_streak >= 3)) {
    const warn = document.createElement('p');
    warn.className = 'note warn';
    warn.textContent = `⚠ ${x.name} failed ${x.fail_streak} mornings in a row.`;
    box.append(warn);
  }
  const remove = document.createElement('button');
  remove.type = 'button'; remove.className = 'btn-ghost'; remove.textContent = 'Remove topic';
  let armed = 0;
  remove.onclick = () => {
    if (armed) { window.clearTimeout(armed); box.remove(); return; }
    remove.textContent = 'Tap again to remove';
    remove.classList.add('danger');
    armed = window.setTimeout(() => { armed = 0; remove.textContent = 'Remove topic'; remove.classList.remove('danger'); }, 3000);
  };
  box.append(remove);
  return box;
}

function readTopics(): TopicDraft[] {
  return [...document.querySelectorAll<HTMLElement>('.topic-edit')].map((el) => {
    const value = (n: string): string => $<HTMLInputElement | HTMLTextAreaElement>(`[name="${n}"]`, el).value;
    return {
      id: el.dataset.id ? Number(el.dataset.id) : null,
      name: value('name'),
      focus: value('focus'),
      sources: lines(value('feeds')).map(parseFeedLine),
      watch: lines(value('watch')).map(parseWatchLine),
    };
  });
}

$('#topics-btn').onclick = async () => {
  try {
    const { topics } = await getJSON<TopicsReply>('/api/topics');
    state.topics = topics;
    $('#topics-rows').replaceChildren(...topics.map((t) => topicBlock(t)));
    $('#topics-error').hidden = true;
    topicsDlg.showModal();
  } catch (e) {
    toast('Could not load your topics: ' + errorMessage(e), 8000);
  }
};
$('#topics-add').onclick = () => {
  const block = topicBlock(null);
  $('#topics-rows').append(block);
  block.scrollIntoView({ block: 'center' });
  $<HTMLInputElement>('[name="name"]', block).focus();
};
$('#topics-cancel').onclick = () => topicsDlg.close();
$('#topics-close').onclick = () => topicsDlg.close();

$<HTMLFormElement>('#topics-form').onsubmit = async (e) => {
  e.preventDefault();
  const err = $('#topics-error');
  const fail = (msg: string): void => { err.textContent = msg; err.hidden = false; };
  const token = await ensureToken();
  if (!token) return;
  const body: TopicsSaveRequest = { topics: readTopics() };
  const r = await fetch('/api/topics', {
    method: 'PUT',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  });
  const j = (await r.json().catch(() => ({}))) as Partial<ApiError>;
  if (r.status === 401) { setToken(''); return fail('Wrong admin token. Try again.'); }
  if (!r.ok) return fail(j.error || `HTTP ${r.status}`);
  setToken(token);
  topicsDlg.close();
  await load(state.day);
};

if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => { /* offline support is optional */ });
void load();
