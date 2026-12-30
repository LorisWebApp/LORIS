# LORIS integration report

Base: `LORIS-complete-selective-integration` (itself built on `LORIS-main-chatbot-updated`). Chatbot files
`assistantApi.ts`, `chatbotEngine.ts`, `chatbotData.ts` are byte-identical to the chatbot-updated archive.

## What was integrated, and from where
| Area | Source chosen | Notes |
|---|---|---|
| Request More Information (Group A / Nathan) | Selective-integration attempt (already in base) | Supabase auth kept. Nathan's hybrid sessions NOT adopted; `database/migrations/hybrid-sessions/` removed. Migrations 20261127-29 add follow-up threads. Not re-tested in this pass. |
| Catalogue (Group B) | Existing Catalogue page, extended | Search now matches title/author/description (null-safe); category chips; "Recommended for you" carousel from the user's favourites' categories (hidden if none). |
| Landing carousels | New `MaterialCarousel` | "Recently added" (real `created_at`) and "Popular" (real favourite + reader counts via `popular_public_materials`, hidden when empty). "Featured" omitted: no featured field exists. |
| Reader themes/fonts/notes/highlights (Group C) | Existing Group C reader (all four themes already present) | Not replaced. PDF highlighting works on the text layer through the same highlights store; scanned PDFs show a message and a "View pages" fallback. |
| Reader performance | New | PDF text extraction is progressive (first pages shown first); PDFs requested with HTTP Range; server file route supports Range. EPUB is not progressive. |
| Offline (Group D) | Group D store, connected to Group C operations | See below. |
| Chatbot | Preserved | Full-page assistant files removed (nothing reachable imported them). |

## Offline wiring (the part that was previously only an unused queue)
- `src/group-d/offline/indexedDB.ts`: DB v2; stores `annotations`, `progress`; queue indexed by `ownerUserId`.
- `annotationStore.ts`: local-first create/update/delete for bookmarks, notes, highlights; progress saved locally.
  Annotation id is the server row id, so replays do not duplicate. Unsynced creates deleted offline are simply dropped.
- `syncManager.ts` + `sync.ts`: single-flight flush of the signed-in user's operations to `POST /api/offline/sync`;
  operations removed only after server `synced`; transient errors retry (8 attempts then wait for the user);
  conflicts/denials are kept and offered as Retry / Keep my version (server accepts `force`).
- `userCrud.ts` and `readingProgress.service.ts` now go through this layer (every reader write path uses them).
- `OfflineSyncBridge` (mounted in `App.tsx`) triggers sync on login, `online`, tab focus and every 60 s.
- Offline materials are filtered by the signed-in user; logout does not delete pending changes.
- `getReaderDocument` reads the saved copy when one exists, so PDFs and EPUBs read offline in the main Reader with
  page/chapter navigation, themes, fonts, notes, highlights, bookmarks and resume position. Offline Library opens them there.
  `/offline-reader/:id` redirects to the Reader; `OfflineEpubReader` removed.

## Files removed (duplicates / unreachable standalone shells)
`pages/user/ChatInterface.tsx`, `components/chatbot/Composer.tsx`, `hooks/useChatSession.ts`, `hooks/useSpeechInput.ts`,
group-a/b/c `App.tsx` + `main.tsx`, group-c `routes/`, `UserLayout`, legacy group-c offline store/hook/page/panel/policy,
`EpubReader.tsx`. About 80 other files under `src/` are not reachable from `src/main.tsx` (listed by
`node scripts/check-imports.mjs`); they were left in place and are not part of the running app.

## Database migrations (apply in order, only those not yet applied)
20261115, 20261116, 20261123, 20261124, 20261127, 20261128, 20261129, 20261201. Never apply the removed hybrid-session SQL.
The repo does NOT define `public.public_materials`, `user_favourites`, `reading_progress` or the user notes/bookmarks/highlights
tables; they must already exist in your Supabase project. `20261201` is plpgsql and creates even if the view is missing,
but works only once it exists. It grants EXECUTE to `anon` (aggregate counts only); drop that grant if undesired.

## Environment variables
Frontend: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_API_BASE_URL`.
Server: `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `R2_ENDPOINT`, `R2_ACCESS_KEY_ID`,
`R2_SECRET_ACCESS_KEY`, `BUCKET_PDF/EPUB/IMAGE/AUDIO/VIDEO`, `URL_*` (as used before), `FRONTEND_ORIGIN`, `APP_URL`,
`EMAIL_FROM`, `RESEND_API_KEY`, `OFFLINE_ACCESS_DAYS`, `TRUST_PROXY`, `PORT`.

## Incomplete / not done
- No canvas-level text selection for the page-image viewer (a second annotation system was deliberately not created).
- EPUB loading is not progressive; no parsed-text cache (file responses are `private, no-store`).
- No "Featured" section (no data). Material management/cover-upload code was not re-audited in this pass.
- The five-second load target is not measured.
- Offline highlights are on extracted text offsets (same as online), not EPUB CFIs.
