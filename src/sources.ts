// The list of things one Morning run collects, and the step number that writes the Brief.
// Kept out of src/index.ts on purpose: Cloudflare treats every named export of the Worker's main
// file as an entry point and refuses anything that is not a function, so a constant exported there
// stops the Worker from starting.
import { FEEDS, type Feed } from './feeds.ts';

export type Source = Feed | { name: string; kev: true };

export const SOURCES: Source[] = [...FEEDS, { name: 'CISA KEV', kev: true }];
export const DIGEST_STEP = SOURCES.length;
