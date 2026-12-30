/**
 * Group C – shared frontend types for the End User library experience.
 *
 * These describe the data the Dashboard and other Group C pages need.
 * The backend must eventually return this shape from GET /api/user/dashboard.
 */

export type MaterialFormat = "PDF" | "EPUB" | "MP3" | "MP4" | "DOCX" | "PPTX" | "IMAGE";

/** Options for the "Format" filter dropdowns (Catalogue and Favourites). */
export const FORMAT_OPTIONS: { value: MaterialFormat; label: string }[] = [
  { value: "PDF", label: "PDF" },
  { value: "EPUB", label: "EPUB" },
  { value: "MP3", label: "Audio (MP3)" },
  { value: "MP4", label: "Video (MP4)" },
  { value: "DOCX", label: "Word (DOCX)" },
  { value: "PPTX", label: "PowerPoint (PPTX)" },
  { value: "IMAGE", label: "Image" },
];

/**
 * Work out a material's format from its stored MIME type and/or file name / URL.
 * Office files are matched on their exact MIME types or extensions, because both
 * Word and PowerPoint MIME types contain "officedocument". Unknown files fall back to PDF.
 */
export function formatFromFileType(fileType?: string | null, fileUrl?: string | null): MaterialFormat {
  const type = String(fileType ?? "").toLowerCase();
  const name = String(fileUrl ?? "").toLowerCase().split(/[?#]/)[0];
  const has = (mime: string, ext: RegExp) => type.includes(mime) || ext.test(name);

  if (has("wordprocessingml.document", /\.docx$/)) return "DOCX";
  if (has("presentationml.presentation", /\.pptx$/)) return "PPTX";
  if (has("epub", /\.epub$/)) return "EPUB";
  if (type.includes("audio") || /\.(mp3|m4a|wav|ogg)$/.test(name)) return "MP3";
  if (type.includes("video") || /\.(mp4|webm|mov)$/.test(name)) return "MP4";
  if (type.includes("image") || /\.(jpe?g|png|gif|webp|svg)$/.test(name)) return "IMAGE";
  return "PDF";
}

export type MaterialKind = "book" | "paper" | "audio" | "video";

export type HighlightColor = "yellow" | "green" | "blue" | "pink";

export interface LibraryMaterial {
  id: string;
  title: string;
  author: string;
  category: string;
  format: MaterialFormat;
  kind: MaterialKind;
  coverUrl?: string | null;
  pageCount?: number;
  durationMinutes?: number;
  fileSizeBytes?: number;
}

export interface ReadingProgressSummary {
  materialId: string;
  percent: number;
  currentPage?: number;
  totalPages?: number;
  chapterTitle?: string;
  lastReadAt: string;
  completed: boolean;
}

export interface ShelfEntry {
  material: LibraryMaterial;
  progress: ReadingProgressSummary;
  isOffline: boolean;
}

export interface AnnotationSummary {
  id: string;
  type: "highlight" | "note";
  materialId: string;
  materialTitle: string;
  page: number;
  quote?: string;
  note?: string;
  color?: HighlightColor;
  createdAt: string;
}

export type OfflineDownloadStatus =
  | "ready"
  | "downloading"
  | "expired"
  | "failed";

export interface OfflineDownloadSummary {
  id: string;
  material: LibraryMaterial;
  sizeBytes: number;
  downloadedAt: string;
  expiresAt: string | null;
  status: OfflineDownloadStatus;
}

export interface DashboardStats {
  activeBooks: number;
  notesAndQuotes: number;
  offlineReady: number;
  readingStreakDays: number;
}

export interface DashboardCounts {
  inProgress: number;
  favourites: number;
  bookmarks: number;
}

export interface DashboardData {
  user: {
    firstName: string;
    displayName: string;
  };
  stats: DashboardStats;
  counts: DashboardCounts;
  currentlyReading: ShelfEntry | null;
  shelf: ShelfEntry[];
  favourites: LibraryMaterial[];
  bookmarked: LibraryMaterial[];
  favouriteIds: string[];
  annotations: AnnotationSummary[];
  offline: {
    downloads: OfflineDownloadSummary[];
  };
  recommended: LibraryMaterial[];
  lastSyncedAt: string | null;
}
