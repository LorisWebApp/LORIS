/**
 * Group C online Reader content service.
 *
 * EPUB files are downloaded and parsed by epubContent.service.ts. Other supported
 * formats use the server's structured reader-document API. Group D is the sole
 * offline-file store; offline blobs are opened from the Offline Library instead
 * of being converted through Group C's legacy encrypted store. Saved copies are read straight from Group D's
 * store by getReaderDocument() below, so one reader serves both online and offline reading.
 */
import type { ReaderDocument } from "../types/reader.types";
import { apiRequest } from "./userApi";
import { getEpubReaderDocument } from "./epubContent.service";
import { getPdfReaderDocument } from "./pdfContent.service";
import { supabase } from "../../../services/supabase";
import { getOfflineMaterial } from "../../../group-d/offline/offlineMaterials";
import type { OfflineMaterialRecord } from "../../../group-d/types/models";


export interface LoadedDocument {
  doc: ReaderDocument;
  source: "online" | "offline";
}


async function getMaterialDetails(materialId: string): Promise<{ title: string; author: string; fileType: string }> {
  const { data, error } = await supabase.from("materials").select("title, author, file_type").eq("id", materialId).maybeSingle();
  if (error) throw error;
  if (!data) throw new Error("The requested material could not be found.");
  return { title: data.title ?? "Untitled book", author: data.author ?? "", fileType: String(data.file_type ?? "").toLowerCase() };
}


function isEpub(fileType: string): boolean {
  return fileType.includes("epub") || fileType.includes("application/epub");
}


function isValidDocument(value: unknown, materialId: string): value is ReaderDocument {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const document = value as Partial<ReaderDocument>;
  return document.id === materialId && Array.isArray(document.pages) && document.pages.length > 0 && Array.isArray(document.chapters);
}


export interface ReaderLoadOptions {
  /** Receives the document again as a PDF's remaining pages finish extracting in the background. */
  onUpdate?: (doc: ReaderDocument) => void;
  isCancelled?: () => boolean;
}

/** The device copy for this user, or undefined if it is not saved, expired, or belongs to another account. */
async function findOfflineCopy(materialId: string): Promise<OfflineMaterialRecord | undefined> {
  try {
    return await getOfflineMaterial(materialId);
  } catch {
    return undefined; // offline access window expired or storage unavailable
  }
}

function kindOfOfflineCopy(record: OfflineMaterialRecord): "epub" | "pdf" | "other" {
  const mime = (record.metadata.mimeType || "").toLowerCase();
  const name = (record.metadata.fileName || "").toLowerCase();
  if (mime.includes("epub") || name.endsWith(".epub")) return "epub";
  if (mime.includes("pdf") || name.endsWith(".pdf")) return "pdf";
  return "other";
}

/**
 * One reader for online and offline. If the material is saved on this device (and still authorised for the
 * signed-in user) the saved copy is read, so it opens instantly and works without a connection; otherwise
 * it is loaded from the server. The same reader features (themes, fonts, notes, highlights, bookmarks and
 * progress) apply in both cases.
 */
export async function getReaderDocument(materialId: string, options: ReaderLoadOptions = {}): Promise<LoadedDocument> {
  const id = materialId.trim();
  if (!id) throw new Error("A valid material ID is required.");

  const online = typeof navigator === "undefined" || navigator.onLine;
  const offlineCopy = await findOfflineCopy(id);

  if (offlineCopy) {
    const kind = kindOfOfflineCopy(offlineCopy);
    const { title, author } = offlineCopy.metadata;
    if (kind === "epub" || kind === "pdf") {
      const document =
        kind === "epub"
          ? await getEpubReaderDocument(id, title, author ?? "", offlineCopy.fileBlob)
          : await getPdfReaderDocument(id, title, author ?? "", { blob: offlineCopy.fileBlob, ...options });
      if (!isValidDocument(document, id)) throw new Error("The saved copy could not be read.");
      return { doc: document, source: "offline" };
    }
  }

  if (!online) {
    throw new Error(
      offlineCopy
        ? "This saved file type opens from the Offline Library."
        : "This material is not saved on this device. Save it for offline use while you are online to read it without a connection.",
    );
  }

  const material = await getMaterialDetails(id);
  const document = isEpub(material.fileType)
    ? await getEpubReaderDocument(id, material.title, material.author)
    : material.fileType.includes("pdf")
      ? await getPdfReaderDocument(id, material.title, material.author, options)
      : await apiRequest<ReaderDocument>(`/materials/${encodeURIComponent(id)}/reader-document`);

  if (!isValidDocument(document, id)) throw new Error("The server returned an invalid reading document.");
  return { doc: document, source: "online" };
}
