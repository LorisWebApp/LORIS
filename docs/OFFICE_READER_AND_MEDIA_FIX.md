# Office reader and media controls integration

## Changes

- Removed the obsolete PDF **View pages** action from Material Details. PDF reading now enters the existing unified Reader through **Read Document**.
- Restored a fullscreen control to the Group C video player. It requests fullscreen on the player container and tracks browser fullscreen changes, including exiting with Escape.
- Replaced the DOCX/PPTX download-only action with **Read DOCX** / **Read PPTX** actions that open a protected in-app Office reader.
- Added `officeContent.service.ts`, which reads DOCX/PPTX Open XML packages in the browser using JSZip. It extracts DOCX paragraphs, heading styles, list paragraphs, tables and inline images; and PPTX slide text, pictures and tables.
- Added `OfficeDocumentViewer.tsx` with slide/page navigation and fullscreen support.
- Office documents are fetched from the authenticated LORIS `/materials/:id/file` endpoint with the authoritative organisation header. The viewer first checks the signed-in user's authorised offline copy.
- Enabled the existing server-authorised **Save offline** action for DOCX and PPTX as well as the other supported material formats.
- Added JSZip as a direct production dependency (it was already present transitively through epubjs in the lockfile).

## Rendering scope

This is an actual in-app reader, not a relabelled download link. DOCX and PPTX Open XML content is parsed locally; files are not uploaded to a third-party document viewer. It preserves readable text, tables and embedded images. It does not claim pixel-perfect Microsoft Office rendering: complex layouts, SmartArt, animations, transitions, embedded media, headers/footers and some advanced formatting may not be reproduced exactly.

## Validation status

Source-level changes were reviewed. A fresh production build could not be run in this environment because dependency installation was unavailable; therefore the complete Vercel build and live R2/offline flows still need deployment verification. No claim of a successful production build is made.
