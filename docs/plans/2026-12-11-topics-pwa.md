# Topics (PWA) Implementation Plan

> **For agentic workers:** Implement this plan task-by-task, in order — one fresh subagent per task (recommended) or inline in one session. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The phone app shows one Brief with a section per Topic, filters news by Topic, refreshes with the new phased pipeline, and lets the owner edit Topics (name, focus, feeds, Watch list) in a Settings screen.

**Architecture:** Same single-file PWA (`web/app.ts`, no framework). It reads the Worker's new JSON shapes from `shared/types.ts`. The reading screens and the Settings dialog stay separate. Plain, text-first styling; the owner will choose a visual taste later.

**Tech Stack:** TypeScript, esbuild (`npm run build`), no UI framework (ADR 0004).

**Depends on:** `docs/plans/2026-12-11-topics-worker.md` fully done (the API exists and `shared/types.ts` has the new types).

## Global Constraints

- No UI framework; keep the bundle small (CLAUDE.md, ADR 0004). Strict TypeScript, no `any`.
- Escape every value put into `innerHTML` with `esc()`.
- The admin token is asked once and remembered in `localStorage` (existing `ensureToken`/`setToken`); a 401 clears it.
- Use the glossary terms in visible text: Topic, Brief, Act now, Worth knowing, Watch list. The reading screen says "Watch list" matches as `⚑`.
- End every commit message with the `Co-Authored-By` line given in the session's attribution reminder.
- Verification: `npm run typecheck && npm test && npm run build`, then a look at the running app (Task 5).

## File Structure

| File | Responsibility |
|---|---|
| `public/index.html` (modify) | shell: Settings button, dynamic filter bar, Settings dialog |
| `public/style.css` (modify) | a few small additions |
| `web/app.ts` (modify) | state, rendering, refresh, Settings editor |
| `shared/types.ts` (modify) | remove the old `Watch*` reply types |

---

### Task 1: HTML shell and styles

**Files:**
- Modify: `public/index.html`, `public/style.css`

- [ ] **Step 1: Header button.** In `public/index.html` replace the `#stack-btn` button with:

```html
      <button id="topics-btn" class="icon-btn" aria-label="Edit topics" title="Edit topics">
        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3 3 8l9 5 9-5-9-5Z"/><path d="m3 13 9 5 9-5"/></svg>
      </button>
```
Change `<p id="subtitle">Security brief</p>` to `<p id="subtitle">Morning brief</p>` and the meta description to `Morning news brief`.

- [ ] **Step 2: Filters are built by the app.** Replace the whole `<div class="filters" ...>` block with `<div class="filters" id="filters" role="group" aria-label="Filter"></div>`.

- [ ] **Step 3: Settings dialog.** Replace the `<dialog id="stack">…</dialog>` block with:

```html
  <dialog id="topics" aria-label="Topics">
    <form id="topics-form">
      <h2>Topics</h2>
      <p class="hint">Each Topic has its own feeds and Watch list. Feeds: one per line, as a web address or
        <code>Name | address</code>. Watch list: one per line, as <code>Name = phrase, phrase</code>
        (whole-word, ignoring case; use <code>render.com</code> rather than <code>render</code>).</p>
      <div id="topics-rows"></div>
      <p id="topics-error" class="error" role="alert" hidden></p>
      <div class="dialog-actions">
        <button type="button" id="topics-add" class="btn-ghost">Add topic</button>
        <button type="button" id="topics-cancel" class="btn-ghost">Cancel</button>
        <button type="submit" class="btn">Save</button>
      </div>
    </form>
  </dialog>
```

- [ ] **Step 4: Styles.** Append to `public/style.css`:

```css
.topic-title { margin: 18px 0 8px; font-size: 15px; letter-spacing: .02em; text-transform: uppercase; opacity: .75; }
.status-line { margin: 0 0 10px; padding: 8px 10px; border-radius: 8px; font-size: 13px; background: var(--med-soft); color: var(--med); }
.also { opacity: .7; font-size: 12px; }
.topic-edit { border: 1px solid rgb(127 127 127 / .3); border-radius: 10px; padding: 10px; margin-bottom: 12px; display: grid; gap: 6px; }
.topic-edit input, .topic-edit textarea { width: 100%; box-sizing: border-box; font: inherit; color: inherit; background: var(--bg);
  border: 1px solid rgb(127 127 127 / .35); border-radius: 8px; padding: 8px; }
.topic-edit textarea { min-height: 84px; }
.topic-edit label { font-size: 12px; opacity: .75; }
.topic-edit .note { font-size: 12px; opacity: .75; margin: 0; }
.topic-edit .warn { color: var(--med); }
```

- [ ] **Step 5: Commit.**

```bash
git add public/index.html public/style.css
git commit -m "feat: add the Topics shell to the app"
```

---

### Task 2: Brief sections and the news list

**Files:**
- Modify: `web/app.ts`

**Interfaces:**
- Consumes: `DigestReply.sections`, `Brief.status`, `Article.topic_id`, `Article.also_in`, `TopicsReply` (Plan A), `rankOf` (`shared/rank.ts`).

- [ ] **Step 1: Imports, types and state.** Replace the top of `web/app.ts` (imports through the `state` declaration) with:

```ts
import { parseBrief, citationsToUrls } from '../shared/brief.ts';
import { rankOf } from '../shared/rank.ts';
import { errorMessage } from '../shared/util.ts';
import type {
  Article, Brief, BriefSectionData, DigestReply, ItemsReply, RunReply, TopicConfig, TopicDraft, TopicsReply,
  TopicsSaveRequest, ApiError,
} from '../shared/types.ts';

type Filter = 'all' | 'watch' | 'urgent' | `topic:${number}`;
const isFilter = (v: string | undefined): v is Filter =>
  v === 'all' || v === 'watch' || v === 'urgent' || (v !== undefined && /^topic:\d+$/.test(v));
```
Keep the helper functions (`$`, `esc`, token helpers, `getJSON`, `ago`, `status`, `share`) unchanged. Replace the `state` declaration with:

```ts
const state: {
  day: string | null; items: Article[]; filter: Filter;
  digest: Brief | null; sections: BriefSectionData[]; topics: TopicConfig[];
} = { day: null, items: [], filter: 'all', digest: null, sections: [], topics: [] };

/** A label's chip colour: Security's labels have their own, the other Topics' map onto them. */
function labelClass(label: string): string {
  const map: Record<string, string> = { 'must-read': 'high', 'good-to-know': 'low', skip: 'info' };
  return `sev-${map[label] ?? label}`;
}
```

- [ ] **Step 2: Render the Brief.** Replace `renderBrief` with:

```ts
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
```

- [ ] **Step 3: Filters and list.** Replace the `filtered`, `SEVERITY_RANK` and `renderList` code and the old `document.querySelectorAll('.filters button')` handler with:

```ts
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
```
Keep the existing `#list` share click handler and the `.tabs` handler.

- [ ] **Step 4: Load Topics with the rest.** In `load()` replace the `Promise.all` and the assignments after it with:

```ts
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
```
and after `$('#subtitle').textContent = …` add `renderFilters();`. Change the subtitle fallback text from `'Security brief'` to `'Morning brief'`. If the selected filter is a Topic that no longer exists, reset it: add `if (!isFilter(state.filter) || (state.filter.startsWith('topic:') && !state.topics.some((t) => `topic:${t.id}` === state.filter))) state.filter = 'all';` before `renderFilters()`.

- [ ] **Step 5: Typecheck what exists.** `npx tsc -p tsconfig.web.json` will still report the refresh and Settings code (Tasks 3 and 4); proceed.

- [ ] **Step 6: Commit.**

```bash
git add web/app.ts
git commit -m "feat: show the Brief per Topic and filter news by Topic"
```

---

### Task 3: Refresh with the phased pipeline

**Files:**
- Modify: `web/app.ts`

- [ ] **Step 1: Replace `runAll`:**

```ts
async function runAll(): Promise<void> {
  const token = await ensureToken();
  if (!token) return;
  const btn = $<HTMLButtonElement>('#refresh');
  const bar = $('#progress');
  const fill = $('div', bar);
  const label = $('span', bar);
  btn.classList.add('spin'); btn.disabled = true; bar.hidden = false;
  const call = async (query: string): Promise<RunReply> => {
    const r = await fetch(`/api/run?${query}`, { method: 'POST', headers: { authorization: `Bearer ${token}` } });
    if (r.status === 401) { setToken(''); throw new Error('wrong token'); }
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    setToken(token);
    return (await r.json()) as RunReply;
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
```

- [ ] **Step 2: Commit.**

```bash
git add web/app.ts
git commit -m "feat: refresh through the collect and digest phases"
```

---

### Task 4: The Topics editor

**Files:**
- Modify: `web/app.ts`, `shared/types.ts`

- [ ] **Step 1: Replace the whole "My stack" section** (from the `// ---- My stack` comment to the end of its `onsubmit` handler) with:

```ts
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
  feeds.value = (t?.sources ?? []).filter((s) => s.kind === 'rss').map((s) => `${s.name} | ${s.url}`).join('\n');
  const watch = document.createElement('textarea');
  watch.name = 'watch';
  watch.value = (t?.watch ?? []).map((w) => `${w.name} = ${w.aliases.join(', ')}`).join('\n');
  box.append(field('Topic', name), field('Focus', focus), field('Feeds', feeds), field('Watch list', watch));
  if (t?.sources.some((s) => s.kind === 'cisa')) {
    const note = document.createElement('p');
    note.className = 'note'; note.textContent = 'CISA exploited vulnerabilities are always included.';
    box.append(note);
  }
  for (const s of (t?.sources ?? []).filter((x) => x.fail_streak >= 3)) {
    const warn = document.createElement('p');
    warn.className = 'note warn';
    warn.textContent = `⚠ ${s.name} failed ${s.fail_streak} mornings in a row.`;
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
```

- [ ] **Step 2: Remove the old types.** In `shared/types.ts` delete `WatchReply`, `WatchSaveRequest` and `WatchSaveReply` (nothing uses them now). Keep `WatchEntryDraft`, `WatchEntry` and `WatchInput`.

- [ ] **Step 3: Typecheck, test, build.**

```bash
npm run typecheck && npm test && npm run build
```
Expected: all pass; `public/app.js` and `public/sw.js` are rebuilt.

- [ ] **Step 4: Commit.**

```bash
git add -A
git commit -m "feat: edit Topics, feeds and Watch lists in the app"
```

---

### Task 5: Look at it running

**Files:** none (verification; fix anything found in the earlier files).

- [ ] **Step 1: Start the app.** `npm run db:init:local`, then start the dev server with `preview_start` (add a `.claude/launch.json` entry for `npm run dev` if none exists; the port is Wrangler's, normally 8787). Workers AI calls go to the real account and need `wrangler login`; if that is not available, check the screens with no Brief and skip the AI-dependent step, saying so.
- [ ] **Step 2: Check on a phone-sized viewport** (`resize_window` preset `mobile`):
  - With no Brief: "No brief yet" and the filter bar shows All / Watch list / Urgent / Security / AI.
  - Open Topics: both starter Topics with their feeds, CISA note under Security.
  - Add a Topic with one feed, Save with a wrong feed address → an inline error; correct it → it saves and a new filter chip appears.
  - Tap Refresh, enter the admin token once (`ADMIN_TOKEN` from `.dev.vars`): progress shows `Topic · Source: n new` per tick, then "Writing brief…", then the Brief with a section per Topic. Reload: the token is remembered.
  - Turn the network off for one feed host or paste a bad feed: the Brief shows the "⚠ 1 source failed: …" line.
  - Read the console (`read_console_messages`) for errors.
- [ ] **Step 3: Changelog.** Under **Unreleased → Added** in `CHANGELOG.md` add: `- **Topics screen.** Edit Topics, their feeds and Watch lists in the app, filter news by Topic, and see each Topic's section in the Brief. A Source that failed 3 mornings in a row is flagged there.`
- [ ] **Step 4: Commit.**

```bash
git add CHANGELOG.md
git commit -m "docs: changelog entry for the Topics screen"
```

---

## Self-review against the spec

- One Brief with a section per Topic, Act now inside each, status line: Task 2.
- Settings separate from reading; Topic name, focus, feeds, Watch list; flagged Source after 3 failed mornings: Task 4.
- Refresh behind the remembered secret: Task 3. Archive of 30 days: the existing day picker, now fed 30 days by the Worker.
- Plain, calm UI with the visual design deferred: Task 1 styles are minimal additions.
- Not covered on purpose: a Source-by-Source "test this feed" button (the first collection reports a bad feed).
