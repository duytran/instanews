import { parseBrief, citationsToUrls } from '../shared/brief.ts';
import { rankOf } from '../shared/rank.ts';
import { errorMessage } from '../shared/util.ts';
import type {
  Article, Brief, FeedTitleReply, BriefSectionData, DigestReply, ItemsReply, PhaseReport, TopicConfig, TopicDraft, TopicsReply,
  TopicsSaveRequest, ApiError,
} from '../shared/types.ts';

type Filter = 'watch' | 'urgent';
const isFilter = (v: string | undefined): v is Filter => v === 'watch' || v === 'urgent';

// ---- Small helpers ----------------------------------------------------------------

function $<T extends HTMLElement = HTMLElement>(selector: string, root: ParentNode = document): T {
  const el = root.querySelector<T>(selector);
  if (!el) throw new Error(`missing element ${selector}`);
  return el;
}

const HTML_ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (s: unknown): string => String(s ?? '').replace(/[&<>"']/g, (c) => HTML_ESCAPES[c] ?? c);

const state: {
  day: string | null; items: Article[]; filters: Set<Filter>; topic: number | null;
  fresh: number; cited: Article[]; next: string | null; digest: Brief | null; sections: BriefSectionData[]; topics: TopicConfig[];
} = { day: null, items: [], fresh: 0, cited: [], next: null, filters: new Set<Filter>(), topic: null, digest: null, sections: [], topics: [] };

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
  const saved = getToken();
  if (saved) return saved;
  // On the Settings page the token has its own pane; the popup is only for the phone screens.
  if (!$('#settings').hidden) { goToAccess('Add your admin token first.'); return null; }
  return askToken();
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
  void loadItems(false);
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
  const byId = new Map(state.cited.map((it) => [it.id, it]));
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
    const urls = new Map(state.cited.map((it) => [it.id, it.url]));
    void share(
      `Brief ${d.day}`,
      shown.map((s) => `${s.topic.name}\n${citationsToUrls(s.body, urls)}`).join('\n\n'),
      location.origin);
  };
}

// ---- News list ----------------------------------------------------------------

function renderFilters(): void {
  const chip = (f: Filter, label: string): string =>
    `<button data-f="${f}" aria-pressed="${state.filters.has(f)}">${esc(label)}</button>`;
  $('#filters').innerHTML = chip('watch', 'Watch list') + chip('urgent', 'Urgent');
}

$('#filters').addEventListener('click', (e) => {
  const target = e.target;
  const b = target instanceof Element ? target.closest<HTMLButtonElement>('button') : null;
  const f = b?.dataset.f;
  if (!isFilter(f)) return;
  if (state.filters.has(f)) state.filters.delete(f); else state.filters.add(f);
  renderFilters();
  void loadItems(false);
});

// The News badge counts Articles published since the News tab was last open.
const SEEN_KEY = 'instanews.newsSeen';
function newsSeen(): number {
  try { return Number(localStorage.getItem(SEEN_KEY)) || 0; } catch { return 0; }
}
function markNewsSeen(): void {
  try { localStorage.setItem(SEEN_KEY, String(Date.now())); } catch { /* storage unavailable */ }
}
function renderBadge(): void {
  $('#count').textContent = state.fresh ? (state.fresh > 99 ? '99+' : String(state.fresh)) : '';
}

const articleDay = (it: Article): string => {
  const t = it.published ? new Date(it.published) : null;
  return t && !Number.isNaN(t.getTime()) ? dayKey(t) : '';
};

function renderList(): void {
  const items = state.items;
  if (!items.length) {
    // Say why the list is empty and offer the way out.
    const narrowed = state.filters.size > 0 || state.topic !== null;
    $('#list').innerHTML = narrowed
      ? `<li class="empty"><p class="empty-title">No stories match</p><p>Nothing fits the Topic and filters you chose.</p>
          <button type="button" id="clear-filters" class="btn-ghost">Show everything</button></li>`
      : `<li class="empty"><p class="empty-title">No stories yet</p><p>Stories appear here as the feeds are collected each morning. You can fetch them now.</p>
          <button type="button" id="news-fetch" class="btn">Fetch news now</button></li>`;
    return;
  }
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
  }).join('') + (state.next ? '<li class="more"><button type="button" id="more" class="btn-ghost">Load more</button></li>' : '');
}

$('#list').addEventListener('click', (e) => {
  const target = e.target;
  if (!(target instanceof Element)) return;
  if (target.closest('#more')) { void loadItems(true); return; }
  if (target.closest('#clear-filters')) {
    state.filters.clear(); state.topic = null; saveTopic(null);
    renderTopicBar(); renderFilters(); renderBrief(); void loadItems(false);
    return;
  }
  if (target.closest('#news-fetch')) { void runAll(); return; }
  const sum = target.closest<HTMLElement>('.sum');
  if (sum) { sum.classList.toggle('open'); return; }
  const b = target.closest<HTMLElement>('.share');
  if (!b) return;
  const it = state.items.find((x) => String(x.id) === b.dataset.id);
  if (it) void share(it.title, `${it.title}\n\n${it.summary || ''}`, it.url);
});

/** The Settings page is for a desktop screen: a phone has no room for the editor, so it never shows there. */
const desktop = window.matchMedia('(min-width: 900px)');

type Tab = 'brief' | 'news' | 'settings';
function showTab(tab: Tab): void {
  document.querySelectorAll<HTMLButtonElement>('.nav button[data-tab]').forEach((x) => {
    if (x.dataset.tab === tab) x.setAttribute('aria-current', 'page'); else x.removeAttribute('aria-current');
  });
  $('#brief').hidden = tab !== 'brief';
  $('#news').hidden = tab !== 'news';
  $('#settings').hidden = tab !== 'settings';
  if (tab === 'news') { markNewsSeen(); state.fresh = 0; renderBadge(); }
  // Coming back to Settings keeps edits that were not saved yet; otherwise it shows what is saved.
  if (tab === 'settings') { showPane('topics'); if (!isDirty()) void loadSettings(); }
  const hash = tab === 'settings' ? '#settings' : '';
  if (location.hash !== hash) history.replaceState(null, '', location.pathname + location.search + hash);
  window.scrollTo(0, 0);
}
document.querySelectorAll<HTMLButtonElement>('.nav button[data-tab]').forEach((b) => {
  b.onclick = () => showTab(b.dataset.tab === 'news' ? 'news' : b.dataset.tab === 'settings' ? 'settings' : 'brief');
});
// Typing #settings into the address bar of an open page opens (or, with an empty hash, leaves) Settings.
type Pane = 'topics' | 'appearance' | 'fetch' | 'access';
const PANES: Pane[] = ['topics', 'appearance', 'fetch', 'access'];
const isPane = (v: string | undefined): v is Pane => PANES.some((p) => p === v);
function showPane(pane: Pane): void {
  document.querySelectorAll<HTMLButtonElement>('.side-nav button[data-pane]').forEach((x) => {
    if (x.dataset.pane === pane) x.setAttribute('aria-current', 'page'); else x.removeAttribute('aria-current');
  });
  for (const name of PANES) $(`#pane-${name}`).hidden = name !== pane;
  if (pane === 'access') renderAccess();
  window.scrollTo(0, 0);
}
document.querySelectorAll<HTMLButtonElement>('.side-nav button[data-pane]').forEach((b) => {
  b.onclick = () => { const v = b.dataset.pane; showPane(isPane(v) ? v : 'topics'); };
});
$('#settings-back').onclick = () => showTab('brief');

window.addEventListener('hashchange', () => {
  if (location.hash === '#settings' || location.hash === '#topics') { if (desktop.matches) showTab('settings'); }
  else if (!$('#settings').hidden) showTab('brief');
});
// A window made narrower while Settings is open (or a phone turned) leaves the page.
desktop.addEventListener('change', () => { if (!desktop.matches && !$('#settings').hidden) showTab('brief'); });

// ---- Loading ------------------------------------------------------------------

let itemsRequest = 0;
/** Fetches one page of the News list for the chosen Topic and filters; `append` adds the next page. */
async function loadItems(append: boolean): Promise<void> {
  const mine = ++itemsRequest;
  const params = new URLSearchParams();
  if (state.topic !== null) params.set('topic', String(state.topic));
  if (state.filters.has('watch')) params.set('watch', '1');
  if (state.filters.has('urgent')) params.set('urgent', '1');
  if (append && state.next) params.set('cursor', state.next);
  try {
    const list = await getJSON<ItemsReply>(`/api/items?${params}`);
    if (mine !== itemsRequest) return; // a newer request replaced this one
    state.items = append ? [...state.items, ...list.items] : list.items;
    state.next = list.next;
    renderList();
  } catch (e) {
    if (mine === itemsRequest) status('Could not load: ' + errorMessage(e));
  }
}

async function load(day?: string | null): Promise<void> {
  status('Loading…');
  try {
    const q = day ? `?day=${day}` : '';
    const seen = newsSeen();
    const [d, topics, fresh] = await Promise.all([
      getJSON<DigestReply>('/api/digest' + q),
      getJSON<TopicsReply>('/api/topics'),
      seen ? getJSON<ItemsReply>(`/api/items?limit=1&since=${encodeURIComponent(new Date(seen).toISOString())}`) : null,
    ]);
    state.digest = d.digest;
    state.sections = d.sections;
    state.cited = d.cited;
    state.fresh = fresh?.fresh ?? 0;
    state.topics = topics.topics;
    state.day = d.digest?.day || null;
    if (state.topic !== null && !state.topics.some((t) => t.id === state.topic)) { state.topic = null; saveTopic(null); }
    renderTopicBar();
    renderFilters();
    renderBrief();
    renderBadge();
    await loadItems(false);
    status(navigator.onLine ? '' : 'Offline – showing saved copy.');
  } catch (e) {
    status('Could not load: ' + errorMessage(e));
  }
}

async function runAll(): Promise<void> {
  const token = await ensureToken();
  if (!token) return;
  const btn = $<HTMLButtonElement>('#refresh');
  const bar = $('#progress');
  const fill = $('div', bar);
  const label = $('span', bar);
  btn.disabled = true; bar.hidden = false;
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
    btn.disabled = false; bar.hidden = true;
  }
}
$('#refresh').onclick = () => { void runAll(); };

// ---- Appearance ---------------------------------------------------------------------

type Theme = 'system' | 'light' | 'dark';
const THEME_KEY = 'instanews.theme';
const THEME_COLOR = { light: '#faf9f7', dark: '#121513' };
const metas = [...document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')];
const metaDefaults = metas.map((m) => m.content);
function savedTheme(): Theme {
  try { const v = localStorage.getItem(THEME_KEY); return v === 'light' || v === 'dark' ? v : 'system'; } catch { return 'system'; }
}
function applyTheme(theme: Theme): void {
  if (theme === 'system') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = theme;
  metas.forEach((m, i) => { m.content = theme === 'system' ? (metaDefaults[i] ?? m.content) : THEME_COLOR[theme]; });
  document.querySelectorAll<HTMLButtonElement>('#theme button').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.theme === theme)));
}
document.querySelectorAll<HTMLButtonElement>('#theme button').forEach((b) => {
  b.onclick = () => {
    const t = b.dataset.theme as Theme;
    try { if (t === 'system') localStorage.removeItem(THEME_KEY); else localStorage.setItem(THEME_KEY, t); } catch { /* storage unavailable */ }
    applyTheme(t);
  };
});
applyTheme(savedTheme());

// ---- Topics editor ------------------------------------------------------------

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', props: Partial<HTMLElementTagNameMap[K]> = {}): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  return Object.assign(e, props);
}

function field(label: string, control: HTMLElement): HTMLLabelElement {
  const l = el('label');
  l.append(label, control);
  return l;
}

function textInput(name: string, value: string, placeholder: string, max?: number): HTMLInputElement {
  const i = el('input', '', { name, value, placeholder });
  if (max) i.maxLength = max;
  i.setAttribute('autocapitalize', 'off'); i.spellcheck = false;
  return i;
}

/** A remove button for a row. */
function removeButton(label: string, row: HTMLElement): HTMLButtonElement {
  const b = el('button', 'row-x', { type: 'button', textContent: '✕' });
  b.setAttribute('aria-label', label);
  b.onclick = () => row.remove();
  return b;
}

/** Looks up a feed's own title once the address is typed, if this phone already has the admin token. */
async function fillFeedName(url: HTMLInputElement, name: HTMLInputElement): Promise<void> {
  const token = getToken();
  if (!token || name.value.trim() || !/^https?:\/\/\S+$/.test(url.value.trim())) return;
  try {
    const r = await fetch(`/api/feed-title?url=${encodeURIComponent(url.value.trim())}`, { headers: { authorization: `Bearer ${token}` } });
    const j = (await r.json()) as Partial<FeedTitleReply>;
    if (r.ok && j.title && !name.value.trim()) name.value = j.title;
  } catch { /* the name defaults to the site's address when saved */ }
}

function feedRow(name: string, address: string): HTMLElement {
  const row = el('div', 'feed-row');
  const url = textInput('feed-url', address, 'Feed address, https://…');
  url.type = 'url'; url.inputMode = 'url';
  const nm = textInput('feed-name', name, 'Name (filled in for you)', 40);
  url.onchange = () => { void fillFeedName(url, nm); };
  row.append(nm, url, removeButton('Remove feed', row));
  return row;
}

/** One Watch list phrase. An entry saved earlier with other aliases keeps them (shown on hover) until it is removed. */
function aliasChip(text: string, aliases: string[] = [text]): HTMLElement {
  const c = el('span', 'alias', { textContent: text });
  c.dataset.v = text;
  c.dataset.a = JSON.stringify(aliases);
  if (aliases.length !== 1 || aliases[0] !== text) c.title = `Also matches: ${aliases.join(', ')}`;
  const x = el('button', '', { type: 'button', textContent: '✕' });
  x.setAttribute('aria-label', `Remove ${text}`);
  x.onclick = () => c.remove();
  c.append(x);
  return c;
}

/** The Watch list as one box of phrases: type a word, then comma or Enter (or leave the box) and it becomes a phrase. */
function watchBox(entries: { name: string; aliases: string[] }[]): HTMLElement {
  const box = el('div', 'watch-box');
  const add = textInput('watch-alias', '', 'Type a word, then comma or Enter', 40);
  add.enterKeyHint = 'done';
  box.append(...entries.map((w) => aliasChip(w.name, w.aliases)), add);
  const commit = (keepLast = false): void => {
    const parts = add.value.split(',');
    const rest = keepLast ? (parts.pop() ?? '') : '';
    const have = new Set([...box.querySelectorAll<HTMLElement>('.alias')].map((c) => (c.dataset.v ?? '').toLowerCase()));
    for (const part of parts) {
      const v = part.trim();
      if (v && !have.has(v.toLowerCase())) { add.before(aliasChip(v)); have.add(v.toLowerCase()); }
    }
    add.value = rest;
  };
  add.oninput = () => { if (add.value.includes(',')) commit(true); };
  add.onkeydown = (e) => {
    if (e.key === 'Enter') { e.preventDefault(); commit(); }
    else if (e.key === 'Backspace' && !add.value) add.previousElementSibling?.remove();
  };
  add.onblur = () => commit();
  box.onclick = (e) => { if (e.target === box) add.focus(); };
  return box;
}

const ICONS = {
  plus: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
  trash: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3"/></svg>',
};

/** A small round icon button; the label is for screen readers and the hover tip. */
function iconButton(icon: keyof typeof ICONS, label: string, cls = ''): HTMLButtonElement {
  const b = el('button', `icon-action ${cls}`.trim(), { type: 'button', title: label });
  b.innerHTML = ICONS[icon];
  b.setAttribute('aria-label', label);
  return b;
}

function topicBlock(t: TopicConfig | null): HTMLElement {
  // One row per Topic: the title always shows, the details open on click (a new Topic starts open).
  const box = document.createElement('details');
  box.className = 'topic-edit';
  box.open = !t;
  if (t) box.dataset.id = String(t.id);
  const head = el('summary');
  const title = el('span', 'topic-name', { textContent: t?.name || 'New topic' });
  const meta = el('span', 'topic-meta', {
    textContent: t ? `${t.sources.length} feed${t.sources.length === 1 ? '' : 's'} · ${t.watch.length} watched${t.sources.some((x) => x.fail_streak >= 3) ? ' · ⚠ failing feed' : ''}` : '',
  });
  head.append(title, meta);
  const body = el('div', 'topic-body');
  box.append(head, body);
  const name = document.createElement('input');
  name.name = 'name'; name.value = t?.name ?? ''; name.maxLength = 40; name.placeholder = 'Topic name, e.g. AI';
  name.oninput = () => { title.textContent = name.value.trim() || 'New topic'; };
  const focus = document.createElement('input');
  focus.name = 'focus'; focus.value = t?.focus ?? ''; focus.maxLength = 200;
  focus.placeholder = 'What matters to you in this Topic?';
  const feeds = el('div', 'rows');
  feeds.append(...(t?.sources ?? []).filter((x) => x.kind === 'rss').map((x) => feedRow(x.name, x.url)));
  const addFeed = iconButton('plus', 'Add feed', 'accent');
  addFeed.onclick = () => { const r = feedRow('', ''); feeds.append(r); $<HTMLInputElement>('[name="feed-url"]', r).focus(); };
  const watch = watchBox(t?.watch ?? []);
  const section = (label: string, action: HTMLElement | null, ...parts: HTMLElement[]): HTMLElement => {
    const sec = el('div', 'section');
    const head = el('div', 'section-head');
    head.append(el('span', 'section-label', { textContent: label }));
    if (action) head.append(action);
    sec.append(head, ...parts);
    return sec;
  };
  body.append(field('Topic', name), field('Focus', focus), section('Feeds', addFeed, feeds), section('Watch list', null, watch));
  if (t?.sources.some((x) => x.kind === 'cisa')) {
    const note = document.createElement('p');
    note.className = 'note'; note.textContent = 'CISA exploited vulnerabilities are always included.';
    body.append(note);
  }
  for (const x of (t?.sources ?? []).filter((y) => y.fail_streak >= 3)) {
    const warn = document.createElement('p');
    warn.className = 'note warn';
    warn.textContent = `⚠ ${x.name} failed ${x.fail_streak} mornings in a row.`;
    body.append(warn);
  }
  // Removing a Topic takes two clicks: the trash icon turns red and asks again.
  const remove = iconButton('trash', 'Remove topic', 'remove');
  let armed = 0;
  remove.onclick = (e) => {
    e.preventDefault(); e.stopPropagation(); // a click here must not open or close the row
    if (armed) { window.clearTimeout(armed); box.remove(); return; }
    remove.classList.add('danger');
    remove.title = 'Click again to remove this topic';
    remove.setAttribute('aria-label', remove.title);
    armed = window.setTimeout(() => {
      armed = 0; remove.classList.remove('danger');
      remove.title = 'Remove topic'; remove.setAttribute('aria-label', 'Remove topic');
    }, 3000);
  };
  head.append(remove);
  return box;
}

function keptAliases(chip: HTMLElement): string[] {
  const name = chip.dataset.v ?? '';
  try {
    const list: unknown = JSON.parse(chip.dataset.a ?? '[]');
    const names = Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string') : [];
    return names.length ? names : [name];
  } catch { return [name]; }
}

function readTopics(): TopicDraft[] {
  return [...document.querySelectorAll<HTMLElement>('.topic-edit')].map((box) => {
    const value = (n: string, root: ParentNode = box): string => $<HTMLInputElement>(`[name="${n}"]`, root).value.trim();
    const rows = (sel: string): HTMLElement[] => [...box.querySelectorAll<HTMLElement>(sel)];
    return {
      id: box.dataset.id ? Number(box.dataset.id) : null,
      name: value('name'),
      focus: value('focus'),
      sources: rows('.feed-row').map((r) => ({ name: value('feed-name', r), url: value('feed-url', r) })).filter((x) => x.url),
      watch: [...box.querySelectorAll<HTMLElement>('.alias')].map((c) => ({ name: c.dataset.v ?? '', aliases: keptAliases(c) })).filter((w) => w.name),
    };
  });
}

// ---- Unsaved changes -----------------------------------------------------------

let savedSnapshot = '[]';
const snapshot = (): string => JSON.stringify(readTopics());
const isDirty = (): boolean => snapshot() !== savedSnapshot;
/** Discard works only while there is something to discard; a note and a dot on the sidebar show unsaved edits. Save stays enabled and says so when there is nothing to save. */
function refreshDirty(): void {
  const dirty = isDirty();
  $<HTMLButtonElement>('#topics-cancel').disabled = !dirty;
  $('#topics-dirty').hidden = !dirty;
  $('.side-nav [data-pane="topics"]').classList.toggle('dirty', dirty);
}
window.addEventListener('beforeunload', (e) => { if (isDirty()) e.preventDefault(); });

/** Fills the Topics page with the saved Topics (this drops edits that were not saved). */
async function loadSettings(): Promise<void> {
  try {
    const { topics } = await getJSON<TopicsReply>('/api/topics');
    state.topics = topics;
    $('#topics-rows').replaceChildren(...topics.map((t) => topicBlock(t)));
    $('#topics-error').hidden = true;
    savedSnapshot = snapshot();
    refreshDirty();
  } catch (e) {
    toast('Could not load your topics: ' + errorMessage(e), 8000);
  }
}
new MutationObserver(refreshDirty).observe($('#topics-rows'), { childList: true, subtree: true });

$('#topics-add').onclick = () => {
  const block = topicBlock(null);
  $('#topics-rows').append(block);
  block.scrollIntoView({ block: 'center' });
  $<HTMLInputElement>('[name="name"]', block).focus();
};

// Discarding takes two clicks: the button asks again before it throws edits away.
const discardBtn = $<HTMLButtonElement>('#topics-cancel');
let discardTimer = 0;
function resetDiscard(): void {
  window.clearTimeout(discardTimer); discardTimer = 0;
  discardBtn.textContent = 'Discard changes'; discardBtn.classList.remove('danger');
}
discardBtn.onclick = () => {
  if (discardTimer) { resetDiscard(); void loadSettings(); return; }
  discardBtn.textContent = 'Click again to discard'; discardBtn.classList.add('danger');
  discardTimer = window.setTimeout(resetDiscard, 3000);
};

// ---- Checking before Save ---------------------------------------------------------

// These mirror the Worker's checks (src/topic-config.ts, src/watch.ts) so a mistake is shown on the field itself.
const MAX_NAME = 40, MAX_FOCUS = 200, MAX_FEEDS = 12, MAX_PHRASES = 30;
interface Problem { box: HTMLDetailsElement | null; input: HTMLElement | null; message: string }

function firstProblem(): Problem | null {
  const boxes = [...document.querySelectorAll<HTMLDetailsElement>('.topic-edit')];
  if (!boxes.length) return { box: null, input: null, message: 'Add at least one topic.' };
  const names = new Set<string>();
  for (const box of boxes) {
    const at = (box0: HTMLDetailsElement, input: HTMLElement | null, message: string): Problem => ({ box: box0, input, message });
    const nameInput = $<HTMLInputElement>('[name="name"]', box);
    const name = nameInput.value.trim();
    if (!name || name.length > MAX_NAME) return at(box, nameInput, `Give this topic a name of 1-${MAX_NAME} characters.`);
    if (names.has(name.toLowerCase())) return at(box, nameInput, `Another topic is already called ${name}.`);
    names.add(name.toLowerCase());
    const focus = $<HTMLInputElement>('[name="focus"]', box);
    if (focus.value.trim().length > MAX_FOCUS) return at(box, focus, `Keep the focus under ${MAX_FOCUS} characters.`);
    const rows = [...box.querySelectorAll<HTMLElement>('.feed-row')].filter((r) => $<HTMLInputElement>('[name="feed-url"]', r).value.trim());
    if (rows.length > MAX_FEEDS) return at(box, box.querySelector('.section-head .icon-action'), `At most ${MAX_FEEDS} feeds in one topic.`);
    for (const r of rows) {
      const url = $<HTMLInputElement>('[name="feed-url"]', r);
      const feedName = $<HTMLInputElement>('[name="feed-name"]', r);
      let ok = true;
      try { ok = /^https?:$/.test(new URL(url.value.trim()).protocol); } catch { ok = false; }
      if (!ok) return at(box, url, 'This is not a web address. Start it with https://');
      const n = feedName.value.trim();
      if (n.length > MAX_NAME || n.includes(',')) return at(box, feedName, `A feed name is 1-${MAX_NAME} characters without commas.`);
    }
    if (!box.dataset.id && !rows.length) return at(box, box.querySelector('.section-head .icon-action'), `Add at least one feed to ${name}.`);
    const phrases = [...box.querySelectorAll<HTMLElement>('.alias')];
    if (phrases.length > MAX_PHRASES) return at(box, $('.watch-box input', box), `At most ${MAX_PHRASES} phrases in a watch list.`);
    const long = phrases.find((c) => (c.dataset.v ?? '').length > MAX_NAME);
    if (long) return at(box, $('.watch-box input', box), `A phrase is longer than ${MAX_NAME} characters: ${long.dataset.v ?? ''}`);
  }
  return null;
}

function clearProblems(): void {
  document.querySelectorAll('.invalid').forEach((x) => { x.classList.remove('invalid'); x.removeAttribute('aria-invalid'); });
  document.querySelectorAll('.has-error').forEach((x) => x.classList.remove('has-error'));
  $('#topics-error').hidden = true;
}
/** Opens the Topic with the mistake, marks the field, scrolls to it and says what is wrong. */
function showProblem(p: Problem): void {
  const err = $('#topics-error');
  err.textContent = p.message; err.hidden = false;
  if (p.box) { p.box.open = true; p.box.classList.add('has-error'); }
  if (p.input) {
    p.input.classList.add('invalid'); p.input.setAttribute('aria-invalid', 'true');
    p.input.scrollIntoView({ block: 'center' });
    p.input.focus();
  }
}
$('#topics-form').addEventListener('input', () => { clearProblems(); refreshDirty(); });

// ---- Saving ---------------------------------------------------------------------

$<HTMLFormElement>('#topics-form').onsubmit = async (e) => {
  e.preventDefault();
  clearProblems();
  if (!isDirty()) { toast('Nothing to save: no changes yet.', 3000); return; }
  const problem = firstProblem();
  if (problem) return showProblem(problem);
  const token = await ensureToken();
  if (!token) return;
  const body: TopicsSaveRequest = { topics: readTopics() };
  const r = await fetch('/api/topics', {
    method: 'PUT',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  });
  const j = (await r.json().catch(() => ({}))) as Partial<ApiError>;
  if (r.status === 401) { setToken(''); goToAccess('That token was not accepted. Type it again; your changes are still waiting.'); return; }
  if (!r.ok) return showProblem({ box: null, input: null, message: j.error || `HTTP ${r.status}` });
  setToken(token);
  toast('Saved');
  await Promise.all([load(state.day), loadSettings()]);
};

// ---- Access (the admin token) ---------------------------------------------------------

function renderAccess(): void {
  const has = !!getToken();
  $('#access-status').textContent = has ? 'A token is saved in this browser.' : 'No token saved yet.';
  $('#access-clear').hidden = !has;
}
function goToAccess(message: string): void {
  showPane('access');
  const err = $('#access-error');
  err.textContent = message; err.hidden = false;
  $<HTMLInputElement>('#access-input').focus();
}
$<HTMLFormElement>('#access-form').onsubmit = (e) => {
  e.preventDefault();
  const input = $<HTMLInputElement>('#access-input');
  const v = input.value.trim();
  const err = $('#access-error');
  if (!v) { err.textContent = 'Type the token first.'; err.hidden = false; input.focus(); return; }
  setToken(v); input.value = ''; err.hidden = true;
  renderAccess();
  toast(isDirty() ? 'Token saved. Your changes are waiting under Topics.' : 'Token saved.');
};
$('#access-show').onclick = () => {
  const input = $<HTMLInputElement>('#access-input');
  const btn = $('#access-show');
  const reveal = input.type === 'password';
  input.type = reveal ? 'text' : 'password';
  btn.textContent = reveal ? 'Hide' : 'Show';
  btn.setAttribute('aria-pressed', String(reveal));
};
$('#access-clear').onclick = () => { setToken(''); renderAccess(); };

if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => { /* offline support is optional */ });
void load().then(() => { if (desktop.matches && (location.hash === '#settings' || location.hash === '#topics')) showTab('settings'); });
