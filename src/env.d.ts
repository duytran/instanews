// Types for the Worker's bindings come from `npm run types` (worker-configuration.d.ts), which reads
// wrangler.jsonc. Secrets are not in that file (they come from `wrangler secret put`, or .dev.vars when
// running locally), so they are declared here. The Telegram pair is optional on purpose.
interface Env {
  ADMIN_TOKEN?: string;
  TELEGRAM_BOT_TOKEN?: string;
  TELEGRAM_CHAT_ID?: string;
  // Only present if the assets binding is ever configured; static files are normally served by
  // Cloudflare before the Worker runs (see run_worker_first in wrangler.jsonc).
  ASSETS?: Fetcher;
}
