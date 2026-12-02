# Verification report (what was and was not run)

Environment: no network, so `npm install` / `tsc -b` / `vite build` could NOT be run.

| Check | Result |
|---|---|
| `npm install`, `npm run build` | **Not run** (registry unreachable). Run locally before deploying. |
| Full TypeScript check | **Not run.** A partial `tsc` with stubbed config (no React types) found no unused locals, undefined names or syntax errors; thousands of React-typing errors are expected noise and prove nothing. |
| Relative imports (`node scripts/check-imports.mjs`) | **Pass:** 0 unresolved across 369 files. |
| `server/index.js` syntax | **Pass** (`node --check`). |
| `vercel.json` | **Pass:** valid JSON. |
| `public/manifest.webmanifest`, `public/service-worker.js` | **Pass:** valid JSON / syntax. Registration present in `src/main.tsx`. Not exercised in a browser. |
| Chatbot files vs authoritative archive | **Pass:** the three listed files are byte-identical. |
| IndexedDB, sync, offline reading, Range requests, carousels, catalogue | **Not run.** Code written and statically checked only. |
| Request More Information flow | **Not re-tested.** |
| Migrations | **Not applied** to any database. |
