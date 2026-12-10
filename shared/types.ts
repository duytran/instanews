// The JSON the Worker sends and the PWA reads, described once.
// The Worker builds its replies from these types and the app parses replies into them,
// so renaming a field here breaks the type check on both sides.
// Types only: no DOM, no Worker APIs.

/** An Article as listed by GET /api/items (an item row without the raw feed text). */
export interface Article {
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

/** One day's Brief as stored. `body` is the model's text with (#id) citations. */
export interface Brief {
  day: string;
  body: string;
  item_count: number;
  created_at: string;
}

/** An entry as the owner enters it. */
export interface WatchInput {
  name: string;
  aliases: string[];
}

/** An entry as stored; `id` is null while the list is still the WATCH_KEYWORDS default. */
export interface WatchEntry extends WatchInput {
  id: number | null;
}

/** What the app sends when saving: aliases may be one comma separated string or a list. */
export interface WatchEntryDraft {
  name: string;
  aliases: string | string[];
}

/** GET /api/digest */
export interface DigestReply {
  digest: Brief | null;
  days: { day: string; item_count: number }[];
  watch: string[];
}

/** GET /api/items */
export interface ItemsReply {
  items: Article[];
}

/** GET /api/watch */
export interface WatchReply {
  entries: WatchEntry[];
}

/** PUT /api/watch, request body */
export interface WatchSaveRequest {
  entries: WatchEntryDraft[];
}

/** PUT /api/watch, reply: the saved list and how many recent Articles were matched again. */
export interface WatchSaveReply extends WatchReply {
  rematched: number;
}

/** What one pipeline step reports. Only the fields of the step that ran are set. */
export interface StepReport {
  step: number;
  source?: string;
  added?: number;
  summarized?: number;
  error?: string | null;
  digest?: string;
  count?: number;
  next: number | null;
}

/** POST /api/run */
export interface RunReply extends StepReport {
  total: number;
}

/** Any failed reply. */
export interface ApiError {
  error: string;
}
