/** The local day (YYYY-MM-DD) for the owner's time zone. */
export function localDay(env: Pick<Env, 'TZ_OFFSET_HOURS'>, ms = Date.now()): string {
  const off = Number(env.TZ_OFFSET_HOURS || 0) * 3600e3;
  return new Date(ms + off).toISOString().slice(0, 10);
}
