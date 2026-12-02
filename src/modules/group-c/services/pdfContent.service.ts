/**
 * Builds a Group C ReaderDocument from a PDF by extracting its text in the browser.
 * The file is fetched through the authenticated API (never a public storage URL) and the
 * result lives in memory only. Image-only (scanned) PDFs have no extractable text and are reported as such.
 */
import * as pdfjs from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import type {
  ReaderDocument,
  ReaderChapter,
  ReaderPage,
} from "../types/reader.types";
import { getAccessToken } from "../../../integration/loris";
import { toHttps } from "../../../lib/secureUrl";

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

type Item = { str: string; transform: number[]; hasEOL?: boolean };

/** Groups positioned text items into lines, then lines into paragraphs by vertical gap. */
export function itemsToParagraphs(items: Item[]): string[] {
  const rows: { y: number; h: number; parts: { x: number; s: string }[] }[] =
    [];
  for (const it of items) {
    if (!it.str || !it.str.trim()) continue;
    const y = it.transform[5];
    const h = Math.abs(it.transform[3]) || 10;
    const x = it.transform[4];
    const row = rows.find((r) => Math.abs(r.y - y) < h * 0.5);
    if (row) row.parts.push({ x, s: it.str });
    else rows.push({ y, h, parts: [{ x, s: it.str }] });
  }
  rows.sort((a, b) => b.y - a.y);
  const paragraphs: string[] = [];
  let current: string[] = [];
  let prev: (typeof rows)[number] | null = null;
  for (const row of rows) {
    const line = row.parts
      .sort((a, b) => a.x - b.x)
      .map((p) => p.s)
      .join(" ")
      .replace(/\s+/g, " ")
      .trim();
    if (!line) continue;
    if (
      prev &&
      prev.y - row.y > Math.max(prev.h, row.h) * 1.8 &&
      current.length
    ) {
      paragraphs.push(current.join(" "));
      current = [];
    }
    current.push(line);
    prev = row;
  }
  if (current.length) paragraphs.push(current.join(" "));
  return paragraphs;
}

async function fetchPdf(materialId: string): Promise<ArrayBuffer> {
  const token = await getAccessToken();
  if (!token) throw new Error("Sign in to read this material.");
  const base = toHttps(
    ((import.meta.env.VITE_API_BASE_URL as string | undefined) ?? "")
      .trim()
      .replace(/\/+$/, ""),
  );
  const res = await fetch(
    `${base}/api/materials/${encodeURIComponent(materialId)}/file`,
    { headers: { Authorization: `Bearer ${token}` } },
  );
  if (!res.ok)
    throw new Error(
      res.status === 404
        ? "This material is not available."
        : "The PDF could not be loaded.",
    );
  return res.arrayBuffer();
}

export interface PdfLoadOptions {
  /** A device copy (Offline Library). When given, nothing is downloaded. */
  blob?: Blob;
  /** Called with an updated document as the remaining pages' text is extracted in the background. */
  onUpdate?: (doc: ReaderDocument) => void;
  /** Return true when a newer load has replaced this one, so background work stops. */
  isCancelled?: () => boolean;
}

/** Pages extracted before the reader is shown (more are tried if the first ones are blank). */
const INITIAL_PAGES = 3;
const MAX_BLANK_PROBE_PAGES = 20;
const UPDATE_EVERY_PAGES = 10;

/**
 * Opens the PDF. Online files are requested with HTTP Range (the server advertises Accept-Ranges), so
 * only the parts pdf.js needs are transferred; if that fails the whole file is fetched as before.
 */
async function openPdf(materialId: string, blob?: Blob): Promise<pdfjs.PDFDocumentProxy> {
  if (blob) return pdfjs.getDocument({ data: new Uint8Array(await blob.arrayBuffer()) }).promise;

  const token = await getAccessToken();
  if (!token) throw new Error("Sign in to read this material.");
  const base = toHttps(((import.meta.env.VITE_API_BASE_URL as string | undefined) ?? "").trim().replace(/\/+$/, ""));
  try {
    return await pdfjs.getDocument({
      url: `${base}/api/materials/${encodeURIComponent(materialId)}/file`,
      httpHeaders: { Authorization: `Bearer ${token}` },
      rangeChunkSize: 262144,
      disableAutoFetch: true,
    }).promise;
  } catch {
    return pdfjs.getDocument({ data: new Uint8Array(await fetchPdf(materialId)) }).promise;
  }
}

async function extractPage(doc: pdfjs.PDFDocumentProxy, number: number): Promise<ReaderPage> {
  const page = await doc.getPage(number);
  const content = await page.getTextContent();
  return { number, chapterId: "ch-1", paragraphs: itemsToParagraphs(content.items as Item[]) };
}

export async function getPdfReaderDocument(
  materialId: string,
  title = "Untitled document",
  author = "",
  options: PdfLoadOptions = {},
): Promise<ReaderDocument> {
  const doc = await openPdf(materialId, options.blob);
  let keepAlive = false;
  try {
    const total = doc.numPages;
    const pages: ReaderPage[] = [];
    let next = 1;

    // First pages only: the reader opens as soon as these are ready instead of waiting for the whole file.
    const firstBatch = Math.min(total, INITIAL_PAGES);
    while (next <= firstBatch) pages.push(await extractPage(doc, next++));
    // A blank cover must not make a text PDF look like a scan: look further before giving up.
    while (!pages.some((p) => p.paragraphs.length) && next <= Math.min(total, MAX_BLANK_PROBE_PAGES)) {
      pages.push(await extractPage(doc, next++));
    }
    if (!pages.some((p) => p.paragraphs.length) && next > total) {
      throw new Error(
        "This PDF has no selectable text (it may be a scan), so it cannot be opened in the text reader. Use “View pages” on the material page instead.",
      );
    }

    const chapters: ReaderChapter[] = [];
    try {
      const outline = await doc.getOutline();
      for (const [i, o] of (outline ?? []).entries()) {
        let pageNo = 1;
        try {
          const dest = typeof o.dest === "string" ? await doc.getDestination(o.dest) : o.dest;
          if (dest) pageNo = (await doc.getPageIndex(dest[0])) + 1;
        } catch {
          /* keep page 1 */
        }
        chapters.push({ id: `ch-${i + 1}`, title: o.title || `Section ${i + 1}`, page: pageNo });
      }
    } catch {
      /* no outline */
    }
    if (!chapters.length) chapters.push({ id: "ch-1", title: title, page: 1 });
    chapters.sort((a, b) => a.page - b.page);

    const assignChapters = (list: ReaderPage[]) => {
      for (const p of list) {
        p.chapterId = [...chapters].reverse().find((c) => c.page <= p.number)?.id ?? chapters[0].id;
      }
    };

    // Remaining pages exist from the start (so page counts, progress and bookmarks are stable)
    // and are marked as loading until their text has been extracted.
    const placeholders: ReaderPage[] = [];
    for (let n = next; n <= total; n++) placeholders.push({ number: n, chapterId: "ch-1", paragraphs: [], loading: true });
    const all = [...pages, ...placeholders];
    assignChapters(all);
    const build = (list: ReaderPage[]): ReaderDocument => ({ id: materialId, title, author, format: "PDF", chapters, pages: list });

    const onUpdate = options.onUpdate;
    if (placeholders.length && onUpdate) {
      keepAlive = true;
      void (async () => {
        try {
          const loaded: ReaderPage[] = [...pages];
          for (let n = next; n <= total; n++) {
            if (options.isCancelled?.()) return;
            const extracted = await extractPage(doc, n);
            loaded.push(extracted);
            if ((n - next + 1) % UPDATE_EVERY_PAGES === 0 || n === total) {
              const rest = all.slice(loaded.length).map((p) => ({ ...p }));
              const snapshot = [...loaded, ...rest];
              assignChapters(snapshot);
              onUpdate(build(snapshot));
            }
          }
        } catch (error) {
          console.error("Background PDF text extraction failed:", error);
        } finally {
          void doc.destroy();
        }
      })();
      return build(all);
    }

    // No background callback: finish everything before returning (previous behaviour).
    for (let n = next; n <= total; n++) pages.push(await extractPage(doc, n));
    assignChapters(pages);
    return build(pages);
  } finally {
    if (!keepAlive) void doc.destroy();
  }
}
