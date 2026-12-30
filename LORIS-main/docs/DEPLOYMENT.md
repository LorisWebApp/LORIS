# Deployment

1. Extract the ZIP; `cd` into the project. `npm install`.
2. Create `.env` (frontend) with the three `VITE_*` values; set the server variables from `docs/INTEGRATION_REPORT.md` where the API runs.
3. Run `npm run build` and fix anything it reports (this was not possible when the project was assembled).
4. Back up your database, then apply only migrations not yet applied, in filename order, in the Supabase SQL editor.
   Confirm `public_materials`, `user_favourites`, `reading_progress` already exist.
5. Local: `npm run dev` (frontend) and start the API with `node server/index.js` (see `README.md`).
6. Check manually: sign in, save a PDF and an EPUB offline, go offline, read, add a highlight/note/bookmark, go online and
   confirm the "waiting to sync" line clears and rows appear in Supabase; sign in as a second user and confirm the first user's downloads are not listed.
7. `git add -A && git commit && git push`. In Vercel import the repo (root = project root), framework Vite, build `npm run build`, output `dist`,
   add the `VITE_*` variables. `vercel.json` is valid JSON. Deploy the API separately wherever `server/` runs and set `VITE_API_BASE_URL` to it.
8. The API must allow your frontend origin (`FRONTEND_ORIGIN`); the `Range` header is now allowed.
