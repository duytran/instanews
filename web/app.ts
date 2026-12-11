import { parseBrief, citationsToUrls } from '../shared/brief.ts';
import { rankOf } from '../shared/rank.ts';
import { errorMessage } from '../shared/util.ts';
import type {
  Article, Brief, BriefSectionData, DigestReply, ItemsReply, PhaseReport, TopicConfig, TopicDraft, TopicsReply,
  TopicsSaveRequest, ApiError,
} from '../shared/types.ts';

type Filter = 'all' | 'watch' | 'urgent' | `topic:${number}`;
const isFilter = (v: string | undefined): v is Filter =>
  v === 'all' || v === 'watch' || v === 'urgent' || (v !== undefined && /^topic:\d+$/.test(v));

// ---- Small helpers ----------------------------------------------------------------

function $<T extends HTMLElement = HTMLElement>(selector: string, root: ParentNode = document): T {
  const el = root.querySelector<T>(selector);
  if (!el) throw new Error(`missing element ${selector}`);
  return el;
}

const HTML_ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (s: unknown): string => String(s ?? '').replace(/[&<>"']/g, (c) => HTML_ESCAPES[c] ?? c);

const state: {
  day: string | null; items: Article[]; filter: Filter;
  digest: Brief | null; sections: BriefSectionData[]; topics: TopicConfig[];
} = { day: null, items: [], filter: 'all', digest: null, sections: [], topics: [] };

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
    const sev = it.severity ? `<span class="chip ${labelClass(it.severity)}">${esc(it.severity)}</span> ` : '';
    const also = it.also_in ? ` <span class="also">also in ${esc(it.also_in.split(',').join(', '))}</span>` : '';
    return `<li><a class="cite-link" href="${esc(it.url)}" target="_blank" rel="noopener">${esc(l.text)}</a>
      <span class="cite">${sev}${esc(it.source)}${also}</span></li>`;
  };
  const section = (sec: BriefSectionData): string =>
    `<h2 class="topic-title">${esc(sec.topic.name)}</h2>` + parseBrief(sec.body).map((s) => {
      const calm = s.title === 'ACT NOW' && s.lines.length === 1 && /nothing urgent/i.test(s.lines[0]?.text ?? '');
      const cls = s.title === 'ACT NOW' ? (calm ? 'act calm' : 'act') : 'know';
      const body = calm ? `<p style="margin:0">Nothing urgent today.</p>`
        : `<ul>${s.lines.map(bullet).join('')}</ul>`;
      return `<div class="card brief ${cls}"><h2>${esc(s.title)}</h2>${body}</div>`;
    }).join('');
  el.innerHTML = `<p class="meta">${esc(d.day)} · ${d.item_count} stories · updated ${esc(ago(d.created_at))}
      <button class="share" id="share-brief">Share</button></p>` +
    (d.status ? `<p class="status-line" role="status">⚠ ${esc(d.status)}</p>` : '') +
    state.sections.map(section).join('');
  $('#share-brief').onclick = () => {
    const urls = new Map(state.items.map((it) => [it.id, it.url]));
    void share(
      `Brief ${d.day}`,
      state.sections.map((s) => `${s.topic.name}\n${citationsToUrls(s.body, urls)}`).join('\n\n'),
      location.origin);
  };
}

// ---- News list ----------------------------------------------------------------

function filtered(): Article[] {
  const f = state.filter;
  return state.items.filter((it) =>
    f === 'all' ? true :
    f === 'watch' ? !!it.watch_hit :
    f === 'urgent' ? rankOf(it.severity) <= 1 :
    it.topic_id === Number(f.slice('topic:'.length)));
}

function renderFilters(): void {
  const chip = (f: Filter, label: string): string =>
    `<button data-f="${f}" aria-pressed="${state.filter === f}">${esc(label)}</button>`;
  $('#filters').innerHTML = chip('all', 'All') + chip('watch', 'Watch list') + chip('urgent', 'Urgent') +
    state.topics.map((t) => chip(`topic:${t.id}`, t.name)).join('');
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

function renderList(): void {
  const items = filtered().sort((a, b) =>
    (b.watch_hit ? 1 : 0) - (a.watch_hit ? 1 : 0) ||
    rankOf(a.severity) - rankOf(b.severity) ||
    String(b.published).localeCompare(String(a.published)));
  $('#count').textContent = state.items.length ? String(state.items.length) : '';
  $('#list').innerHTML = items.length ? items.map((it) => `
    <li class="item">
      <a class="title" href="${esc(it.url)}" target="_blank" rel="noopener">${esc(it.title)}</a>
      ${it.summary ? `<p>${esc(it.summary)}</p>` : '<p><i>Summary pending…</i></p>'}
      <div class="row">
        ${it.severity ? `<span class="chip ${labelClass(it.severity)}">${esc(it.severity)}</span>` : ''}
        ${it.watch_hit ? `<span class="chip watch">⚑ ${esc(it.watch_hit)}</span>` : ''}
        <span>${esc(it.source)} · ${esc(ago(it.published))}</span>
        ${it.also_in ? `<span class="also">also in ${esc(it.also_in.split(',').join(', '))}</span>` : ''}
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
      ? d.days.map((x) => `<option value="${x.day}">${x.day}</option>`).join('')
      : '<option>Today</option>';
    if (state.day) sel.value = state.day;
    $('#subtitle').textContent = state.topics.length ? state.topics.map((t) => t.name).join(' · ') : 'Morning brief';
    if (state.filter.startsWith('topic:') && !state.topics.some((t) => `topic:${t.id}` === state.filter)) state.filter = 'all';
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
  } catch (e) {
    status('Refresh failed: ' + errorMessage(e));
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
  feeds.name = 'feeds';
  feeds.value = (t?.sources ?? []).filter((x) => x.kind === 'rss').map((x) => `${x.name} | ${x.url}`).join('\n');
  const watch = document.createElement('textarea');
  watch.name = 'watch';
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
  remove.onclick = () => box.remove();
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
    status('Could not load your topics: ' + errorMessage(e));
  }
};
$('#topics-add').onclick = () => $('#topics-rows').append(topicBlock(null));
$('#topics-cancel').onclick = () => topicsDlg.close();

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
