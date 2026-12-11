import type { WatchInput } from '../shared/types.ts';

/** One Topic as the owner saves it (validated by `validateTopics`, added with the Topic API). */
export interface TopicInput {
  id: number | null;
  name: string;
  focus: string;
  sources: { name: string; url: string }[];
  watch: WatchInput[];
}
