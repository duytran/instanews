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
  topic_id: number;
  /** Other Sources that reported the same story, comma separated. */
  also_in: string | null;
}

/** One day's Brief as stored. `body` is the model's text with (#id) citations. */
export interface Brief {
  day: string;
  body: string;
  item_count: number;
  created_at: string;
  /** What went wrong this morning (failed Sources, Summaries still waiting), or null. */
  status: string | null;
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
  /** One section per Topic; empty when there is no Brief. */
  sections: BriefSectionData[];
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

// ---- Topics ------------------------------------------------------------------

/** Which set of labels a Topic's Articles use: Security's severities, or must-read / good-to-know / skip. */
export type Scale = 'severity' | 'importance';

export interface TopicSummary {
  id: number;
  slug: string;
  name: string;
  focus: string;
  scale: Scale;
}

export interface SourceInfo {
  id: number;
  name: string;
  url: string;
  kind: 'rss' | 'cisa';
  fail_streak: number;
}

/** A Topic with its Sources and Watch list, as GET /api/topics lists it. */
export interface TopicConfig extends TopicSummary {
  sources: SourceInfo[];
  watch: WatchEntry[];
}

/** One Topic's part of a Brief. */
export interface BriefSectionData {
  topic: TopicSummary;
  body: string;
  item_count: number;
}

/** GET /api/topics */
export interface TopicsReply {
  topics: TopicConfig[];
  max_topics: number;
}

/** What the app sends when saving one Topic. `id` is null for a new Topic. */
export interface TopicDraft {
  id: number | null;
  name: string;
  focus: string;
  sources: { name: string; url: string }[];
  watch: WatchEntryDraft[];
}

/** PUT /api/topics, request body */
export interface TopicsSaveRequest {
  topics: TopicDraft[];
}

/** PUT /api/topics, reply */
export interface TopicsSaveReply extends TopicsReply {
  rematched: number;
}

export type Phase = 'collect' | 'digest';

/** POST /api/run: what one pipeline step did. (Replaces StepReport/RunReply once the app uses it.) */
export interface PhaseReport {
  phase: Phase;
  source?: string;
  topic?: string;
  added?: number;
  summarized?: number;
  error?: string | null;
  day?: string;
  count?: number;
  /** Sources still to collect today; the app keeps calling `collect` until this is 0. */
  remaining: number;
}
