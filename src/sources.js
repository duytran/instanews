// The list of things one Morning run collects, and the step number that writes the Brief.
// Kept out of src/index.js on purpose: Cloudflare treats every named export of the Worker's main
// file as an entry point and refuses anything that is not a function, so a constant exported there
// stops the Worker from starting.
import { FEEDS } from './feeds.js';

export const SOURCES = [...FEEDS, { name: 'CISA KEV', kev: true }];
export const DIGEST_STEP = SOURCES.length;
