# LORIS Group B + Group C Integration Fix Report

## What was wrong in the previous integration

1. The Group C Reader and media player existed, and the Reader route was registered, but the normal material-details journey did not use them for audio/video. The **Listen Now** and **Watch Video** buttons opened the older modal viewer (`ProtectedMedia`) instead. As a result, users did not reach Group C's player and its playback controls.
2. Group B's backend file and playback endpoints checked `X-Organisation-Id` only when the header happened to be present. That made tenant context optional on protected file delivery.
3. Group C's PDF, EPUB and media service requests did not consistently attach the material's organisation ID. Group B's material-details offline flow also omitted the header on the final file fetch.
4. The integrated MediaPlayer had speed and 10-second seek controls, but did not retain the volume and mute controls from the previous in-Reader player implementation.

## Fixes applied

- Audio and video actions in Group B Material Details now navigate to `/user/reader/:id`, which is registered in `src/App.tsx` and renders Group C's Reader.
- The Reader detects MP3/MP4 material types, requests the authenticated `/materials/:id/playback-url` endpoint and renders Group C's `MediaPlayer`.
- The player retains play/pause, seek, 10-second rewind/forward and speed selection, and now also provides volume and mute controls. It resets state when the media source changes and reports media-element errors.
- Added `getMaterialOrganisationHeaders()` to resolve the organisation ID from the authenticated Supabase material record.
- Group C PDF, EPUB and media file requests now send `X-Organisation-Id` where the material is organisation-owned.
- Group B protected file and offline-download requests, Group D offline-save requests, and the protected-file hook now send the same header.
- The backend now requires `X-Organisation-Id` for organisation-owned file delivery, playback URL creation and offline download grants; it rejects mismatches. It continues to allow legacy/global materials with a null organisation ID.
- The backend continues to enforce that an organisation-owned R2 object key begins with `org-{organisation_id}/`.

## Verification performed

- Relative import scan: 0 unresolved imports across 382 source files.
- TypeScript/TSX syntax parsing: 382 files parsed, 0 syntax diagnostics.
- Node syntax check: `server/index.js` passed.
- Tenant-boundary checks: missing tenant header rejected (400), mismatched tenant rejected (403), matching tenant accepted, legacy/global material without a tenant accepted.
- Static end-to-end wiring assertions: Material Details audio/video actions route to the Group C Reader; the Reader calls the playback URL endpoint with tenant context; the Reader and Reading History routes are registered; Reading History search is connected to its filtered result set.

## Not verified in this environment

A full `npm run build` could not be completed because dependencies were not available locally and `npm ci` timed out. Live Supabase/R2 access, browser playback and deployed CORS behaviour still require the project's environment credentials and a real browser session. The source-level checks above are not a substitute for those live tests.
