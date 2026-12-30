# Group B + Group C selective integration

## Group B: tenant storage isolation
- Preserved the main branch's existing organisation-scoped R2 upload keys (`org-<organisationId>/...`), authenticated upload flow, organisation membership checks, and organisation-scoped deletion checks.
- Added the Group B file-delivery checks: an optional `X-Organisation-Id` header must match the material owner when supplied, and the R2 object key must always begin with that material's `org-<organisationId>/` prefix.
- Added the same organisation-header and R2-prefix checks to the new media playback URL route.
- Kept the main branch's upload/authentication UI. The Group B branch's alternate upload implementation was not copied because it contains a hard-coded organisation fallback (`orgId = 5`) and can continue after authentication fails.

## Guest access decision
- Retained the existing public catalogue preview. Guests can browse the public catalogue/material details, but reading and media playback still require authentication through the protected Reader and authenticated server endpoints.
- The main branch already had the `public_materials` catalogue path, public guest layout, and landing-page material carousels. No landing-page redesign was necessary for this integration.
- Do not expose R2 object URLs or the playback URL endpoint to unauthenticated guests.

## Group C: media and history
- Integrated Group C's Reader changes and reusable MediaPlayer component.
- Audio/video playback uses a short-lived, authenticated R2 presigned URL so the browser can stream media without downloading the entire file first.
- Added 10-second rewind/forward controls and playback-speed choices (0.75x to 2x) to the media player.
- Integrated the Reading History search and status filter (all, paused/in progress, completed).
- Existing PDF/EPUB reader, annotations, Group D offline library and route structure remain based on the main branch.

## Verification performed
- `node --check server/index.js`: passed.
- `node --check server/hybrid-sessions/index.js`: passed.
- `node scripts/check-imports.mjs`: 0 unresolved relative imports.
- Full TypeScript/Vite build and live Supabase/R2/browser playback tests were not run in this environment. Apply and verify in a staging environment before deployment.
