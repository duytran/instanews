// Builds the PWA from TypeScript into public/ (the files the Worker serves).
//   node scripts/build.mjs           one build
//   node scripts/build.mjs --watch   rebuild when web/ or shared/ change
import { build, context } from 'esbuild';

const watch = process.argv.includes('--watch');
// Builds are minified (smaller, and no source-path comments); only the standalone --watch stays readable.
const common = { bundle: true, target: 'es2022', logLevel: 'info', minify: !watch };
const jobs = [
  // The app: an ES module, loaded with <script type="module"> (shared/ code is bundled in).
  { ...common, entryPoints: ['web/app.ts'], outfile: 'public/app.js', format: 'esm' },
  // The service worker: a classic script.
  { ...common, entryPoints: ['web/sw.ts'], outfile: 'public/sw.js', format: 'iife' },
];

if (watch) {
  const contexts = await Promise.all(jobs.map((job) => context(job)));
  await Promise.all(contexts.map((c) => c.watch()));
  console.log('watching web/ and shared/ …');
} else {
  await Promise.all(jobs.map((job) => build(job)));
}
