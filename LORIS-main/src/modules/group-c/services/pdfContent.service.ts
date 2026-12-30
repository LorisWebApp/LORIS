/**
 * Builds a Group C ReaderDocument from a PDF by extracting its text in the browser.
 * The file is fetched through the authenticated API (never a public storage URL).
 * The result lives in memory only.
 *
 * Image-only (scanned) PDFs have no extractable text and are reported as such.
 */

import * as pdfjs from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";

import type {
  ReaderDocument,
  ReaderChapter,
  ReaderPage,
} from "../types/reader.types";

import {
  API_BASE_URL,
  getAccessToken,
  getMaterialOrganisationHeaders,
} from "./userApi";

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

type Item = {
  str: string;
  transform: number[];
  hasEOL?: boolean;
};

/** Groups positioned text items into lines, then paragraphs by vertical gap. */
export function itemsToParagraphs(items: Item[]): string[] {
  const rows: {
    y: number;
    h: number;
    parts: { x: number; s: string }[];
  }[] = [];

  for (const item of items) {
    if (!item.str || !item.str.trim()) continue;

    const y = item.transform[5];
    const h = Math.abs(item.transform[3]) || 10;
    const x = item.transform[4];

    const row = rows.find((existing) => Math.abs(existing.y - y) < h * 0.5);

    if (row) {
      row.parts.push({ x, s: item.str });
    } else {
      rows.push({ y, h, parts: [{ x, s: item.str }] });
    }
  }

  rows.sort((a, b) => b.y - a.y);

  const paragraphs: string[] = [];
  let current: string[] = [];
  let previous: (typeof rows)[number] | null = null;

  for (const row of rows) {
    const line = row.parts
      .sort((a, b) => a.x - b.x)
      .map((part) => part.s)
      .join(" ")
      .replace(/\s+/g, " ")
      .trim();

    if (!line) continue;

    if (
      previous &&
      previous.y - row.y > Math.max(previous.h, row.h) * 1.8 &&
      current.length
    ) {
      paragraphs.push(current.join(" "));
      current = [];
    }

    current.push(line);
    previous = row;
  }

  if (current.length) {
    paragraphs.push(current.join(" "));
  }

  return paragraphs;
}

/**
 * Downloads the PDF through the authenticated Group C API.
 */
async function fetchPdf(materialId: string): Promise<ArrayBuffer> {
  const token = await getAccessToken();

  if (!token) {
    throw new Error("Your session has expired. Please sign in again.");
  }
  const organisationHeaders = await getMaterialOrganisationHeaders(materialId);

  let response: Response;

  try {
    response = await fetch(
      `${API_BASE_URL}/materials/${encodeURIComponent(materialId)}/file`,
      {
        method: "GET",
        headers: {
          Accept: "application/pdf",
          Authorization: `Bearer ${token}`,
          ...organisationHeaders,
        },
      },
    );
  } catch {
    throw new Error(
      "Could not reach the LORIS server. Check your internet connection and try again.",
    );
  }

  if (!response.ok) {
    let serverMessage = "";

    try {
      const body = await response.json();
      serverMessage = body?.message || body?.error || "";
    } catch {
      // The server may return a non-JSON error response.
    }

    if (response.status === 401) {
      throw new Error("Your session has expired. Please sign in again.");
    }

    if (response.status === 403) {
      throw new Error("You do not have permission to access this material.");
    }

    if (response.status === 404) {
      throw new Error("This material or its file could not be found.");
    }

    throw new Error(
      serverMessage ||
        `The PDF could not be loaded (server error ${response.status}).`,
    );
  }

  const buffer = await response.arrayBuffer();

  if (!buffer.byteLength) {
    throw new Error("The server returned an empty PDF file.");
  }

  return buffer;
}

export interface PdfLoadOptions {
  /** A device copy from Offline Library. When supplied, nothing is downloaded. */
  blob?: Blob;

  /** Called when more pages have been extracted in the background. */
  onUpdate?: (doc: ReaderDocument) => void;

  /** Returns true when a newer load has replaced this one. */
  isCancelled?: () => boolean;
}

/** Pages extracted before the reader is shown. */
const INITIAL_PAGES = 3;
const MAX_BLANK_PROBE_PAGES = 20;
const UPDATE_EVERY_PAGES = 10;

/**
 * Opens the PDF.
 *
 * Online files are first requested using PDF.js HTTP Range support.
 * If range loading fails, the service falls back to downloading the complete
 * file through the authenticated API.
 *
 * Offline files are loaded directly from their locally saved Blob.
 */
async function openPdf(
  materialId: string,
  blob?: Blob,
): Promise<pdfjs.PDFDocumentProxy> {
  if (blob) {
    return pdfjs.getDocument({
      data: new Uint8Array(await blob.arrayBuffer()),
    }).promise;
  }

  const token = await getAccessToken();

  if (!token) {
    throw new Error("Your session has expired. Please sign in again.");
  }
  const organisationHeaders = await getMaterialOrganisationHeaders(materialId);

  try {
    return await pdfjs.getDocument({
      url: `${API_BASE_URL}/materials/${encodeURIComponent(materialId)}/file`,
      httpHeaders: {
        Authorization: `Bearer ${token}`,
        ...organisationHeaders,
      },
      rangeChunkSize: 262144,
      disableAutoFetch: true,
    }).promise;
  } catch (rangeError) {
    console.warn(
      "PDF range loading failed. Trying a complete authenticated download.",
      rangeError,
    );

    try {
      const buffer = await fetchPdf(materialId);

      return await pdfjs.getDocument({
        data: new Uint8Array(buffer),
      }).promise;
    } catch (downloadError) {
      console.error("PDF download failed:", downloadError);

      if (downloadError instanceof Error) {
        throw downloadError;
      }

      throw new Error("The PDF could not be loaded.");
    }
  }
}

async function extractPage(
  doc: pdfjs.PDFDocumentProxy,
  number: number,
): Promise<ReaderPage> {
  const page = await doc.getPage(number);
  const content = await page.getTextContent();

  return {
    number,
    chapterId: "ch-1",
    paragraphs: itemsToParagraphs(content.items as Item[]),
  };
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

    // Extract the first few pages before displaying the reader.
    const firstBatch = Math.min(total, INITIAL_PAGES);

    while (next <= firstBatch) {
      pages.push(await extractPage(doc, next++));
    }

    // A blank cover should not make a text PDF look like a scanned PDF.
    while (
      !pages.some((page) => page.paragraphs.length) &&
      next <= Math.min(total, MAX_BLANK_PROBE_PAGES)
    ) {
      pages.push(await extractPage(doc, next++));
    }

    if (!pages.some((page) => page.paragraphs.length) && next > total) {
      throw new Error(
        "This PDF has no selectable text (it may be a scan), so it cannot be opened in the text reader. Use “View pages” on the material page instead.",
      );
    }

    const chapters: ReaderChapter[] = [];

    try {
      const outline = await doc.getOutline();

      for (const [index, item] of (outline ?? []).entries()) {
        let pageNumber = 1;

        try {
          const destination =
            typeof item.dest === "string"
              ? await doc.getDestination(item.dest)
              : item.dest;

          if (destination) {
            pageNumber = (await doc.getPageIndex(destination[0])) + 1;
          }
        } catch {
          // Keep the default page number.
        }

        chapters.push({
          id: `ch-${index + 1}`,
          title: item.title || `Section ${index + 1}`,
          page: pageNumber,
        });
      }
    } catch {
      // PDFs may not have an outline.
    }

    if (!chapters.length) {
      chapters.push({
        id: "ch-1",
        title,
        page: 1,
      });
    }

    chapters.sort((a, b) => a.page - b.page);

    const assignChapters = (list: ReaderPage[]) => {
      for (const page of list) {
        page.chapterId =
          [...chapters].reverse().find((chapter) => chapter.page <= page.number)
            ?.id ?? chapters[0].id;
      }
    };

    // Create placeholders so page counts remain stable.
    const placeholders: ReaderPage[] = [];

    for (let number = next; number <= total; number++) {
      placeholders.push({
        number,
        chapterId: "ch-1",
        paragraphs: [],
        loading: true,
      });
    }

    const all = [...pages, ...placeholders];

    assignChapters(all);

    const build = (list: ReaderPage[]): ReaderDocument => ({
      id: materialId,
      title,
      author,
      format: "PDF",
      chapters,
      pages: list,
    });

    const onUpdate = options.onUpdate;

    if (placeholders.length && onUpdate) {
      keepAlive = true;

      void (async () => {
        try {
          const loaded: ReaderPage[] = [...pages];

          for (let number = next; number <= total; number++) {
            if (options.isCancelled?.()) return;

            const extracted = await extractPage(doc, number);
            loaded.push(extracted);

            if (
              (number - next + 1) % UPDATE_EVERY_PAGES === 0 ||
              number === total
            ) {
              const remaining = all
                .slice(loaded.length)
                .map((page) => ({ ...page }));

              const snapshot = [...loaded, ...remaining];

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

    // Without a background callback, extract all pages before returning.
    for (let number = next; number <= total; number++) {
      pages.push(await extractPage(doc, number));
    }

    assignChapters(pages);

    return build(pages);
  } finally {
    if (!keepAlive) {
      void doc.destroy();
    }
  }
}
