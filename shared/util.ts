// Tiny helpers used by both the Worker and the PWA (no DOM, no Worker APIs).

/** The message of a thrown value, whatever it is. */
export const errorMessage = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** True for a non-null object, so its properties can be read as `unknown` and narrowed. */
export const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;
