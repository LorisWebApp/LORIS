import { listOfflineMaterials } from "../../../group-d/offline/offlineMaterials";
import { isAccessValid } from "../../../types/offline";
import type { OfflineMaterialMetadata } from "../../../group-d/types/models";

import type {
  DashboardData,
  LibraryMaterial,
  OfflineDownloadStatus,
  AnnotationSummary,
  HighlightColor,
} from "../types/userLibrary.types";

const API_BASE = ((import.meta.env.VITE_API_BASE_URL as string | undefined) ?? "/api").replace(/\/$/, "");

interface DashboardPayload {
  user: { email?: string };
  profile: { full_name: string | null };
  readingProgress: Array<Record<string, any>>;
  favourites: Array<{ material_id: string }>;
  notes: Array<Record<string, any>>;
  highlights: Array<Record<string, any>>;
  bookmarks: Array<Record<string, any>>;
  materials: Array<Record<string, any>>;
}

async function getDashboardPayload(): Promise<DashboardPayload> {
  const response = await fetch(`${API_BASE}/user/dashboard`, { credentials: "include" });
  if (!response.ok) {
    let message = "Unable to load dashboard data. Please try again.";
    try {
      const body = await response.json();
      if (typeof body.error === "string") message = body.error;
    } catch { /* use the fallback message */ }
    throw new Error(message);
  }
  return response.json() as Promise<DashboardPayload>;
}

// Convert a Supabase material row into the format used by Group C.
function material(row: Record<string, any>): LibraryMaterial {
  const raw = String(row.file_type ?? "").toLowerCase();

  let format: LibraryMaterial["format"] = "PDF";

  if (raw.includes("epub")) {
    format = "EPUB";
  } else if (raw.includes("audio") || raw.includes("mpeg")) {
    format = "MP3";
  } else if (raw.includes("video") || raw.includes("mp4")) {
    format = "MP4";
  } else if (raw.includes("docx")) {
    format = "DOCX";
  } else if (raw.includes("pptx")) {
    format = "PPTX";
  }

  return {
    id: row.id,
    title: row.title,
    author: row.author ?? "",
    category: row.category?.name ?? "General",
    format,
    kind: format === "MP3" ? "audio" : format === "MP4" ? "video" : "book",
    coverUrl: row.image_url ?? null,
    fileSizeBytes: row.file_size ?? undefined,
  };
}

// Convert the stored highlight colour to a supported Group C colour.
function highlightColor(value: unknown): HighlightColor {
  const color = String(value ?? "").toLowerCase();

  if (
    color === "yellow" ||
    color === "green" ||
    color === "blue" ||
    color === "pink"
  ) {
    return color;
  }

  return "yellow";
}

export async function fetchDashboard(): Promise<DashboardData> {
  const [
    payload,
    offlineMetadata,
  ] = await Promise.all([
    getDashboardPayload(),
    listOfflineMaterials().catch(() => [] as OfflineMaterialMetadata[]),
  ]);
  const fullName = payload.profile.full_name || payload.user.email || "LORIS reader";

  // Combine recommendation materials and linked materials.
  const materialMap = new Map<string, LibraryMaterial>();

  for (const row of payload.materials) {
    const mapped = material(row as Record<string, any>);
    materialMap.set(mapped.id, mapped);
  }

  const allMaterials = [...materialMap.values()];

  // Get the user's current reading shelf.
  const shelf = payload.readingProgress.flatMap((row) => {
    const linkedMaterial = materialMap.get(String(row.material_id));
    if (!linkedMaterial) return [];
    return [{
      material: linkedMaterial,
      progress: {
        materialId: String(row.material_id),
        percent: Number(row.progress_percentage ?? 0),
        currentPage: row.current_page,
        totalPages: row.total_pages,
        lastReadAt: row.last_read_at ?? row.updated_at ?? row.created_at ?? "",
        completed: Boolean(row.completed),
      },
      isOffline: false,
    }];
  });
  const inProgress = shelf.filter((entry) => !entry.progress.completed);
  const completed = shelf.filter((entry) => entry.progress.completed);
  const favouriteIds = [...new Set(payload.favourites.map((row) => String(row.material_id)))];
  const favourites = favouriteIds.map((id) => materialMap.get(id)).filter((item): item is LibraryMaterial => Boolean(item));

  // Build the actual bookmarked materials.
  // Multiple bookmarks for different pages of the same material
  // produce one material entry in the dashboard's bookmarked list.
  const bookmarkedIds: string[] = Array.from(new Set(
    payload.bookmarks.map((row) => String(row.material_id)),
  ));

  const bookmarked = bookmarkedIds
    .map((id) => materialMap.get(id))
    .filter((item): item is LibraryMaterial => Boolean(item));

  // Convert notes into dashboard annotations.
  const notes: AnnotationSummary[] = payload.notes.map((row) => {
    const linkedMaterial = materialMap.get(row.material_id);

    return {
      id: row.id,
      type: "note",
      materialId: row.material_id,
      materialTitle: linkedMaterial?.title ?? "Unknown material",
      page: Number(row.page_number ?? 1),
      note: row.note_content ?? "",
      createdAt: row.created_at ?? "",
    };
  });

  // Convert highlights into dashboard annotations.
  const highlights: AnnotationSummary[] = payload.highlights.map(
    (row) => {
      const linkedMaterial = materialMap.get(row.material_id);

      return {
        id: row.id,
        type: "highlight",
        materialId: row.material_id,
        materialTitle: linkedMaterial?.title ?? "Unknown material",
        page: Number(row.page_number ?? 1),
        quote: row.highlighted_text ?? "",
        color: highlightColor(row.highlight_color),
        createdAt: row.created_at ?? "",
      };
    },
  );

  // Combine notes and highlights, newest first.
  const annotations = [...notes, ...highlights].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
  );

  // Group D's IndexedDB is the single source of offline material storage.
  const downloads = (offlineMetadata ?? []).map((meta) => {
    const status: OfflineDownloadStatus = isAccessValid(meta) ? "ready" : "expired";
    const row = {
      id: meta.id,
      title: meta.title,
      author: meta.author ?? "",
      category: meta.category ?? "General",
      format: String(meta.mimeType ?? "").toLowerCase().includes("epub") ? "EPUB" as const
        : String(meta.mimeType ?? "").toLowerCase().includes("audio") ? "MP3" as const
        : String(meta.mimeType ?? "").toLowerCase().includes("video") ? "MP4" as const : "PDF" as const,
      kind: String(meta.mimeType ?? "").toLowerCase().includes("audio") ? "audio" as const
        : String(meta.mimeType ?? "").toLowerCase().includes("video") ? "video" as const : "book" as const,
      coverUrl: meta.coverUrl ?? null,
      fileSizeBytes: meta.fileSize,
    };
    return { id: meta.id, material: row, sizeBytes: Number(meta.fileSize ?? 0), downloadedAt: meta.savedAt, expiresAt: meta.offlineAllowedUntil, status };
  });


  // Find the most recently read unfinished material.
  const currentlyReading =
    shelf
    .filter((entry) => !entry.progress.completed)
      .sort(
        (a, b) =>
          new Date(b.progress.lastReadAt).getTime() -
          new Date(a.progress.lastReadAt).getTime(),
      )[0] ?? null;

  // Exclude materials already on the user's shelf or saved lists.
  const excludedIds = new Set([
    ...shelf.map((entry) => entry.material.id),
    ...favourites.map((item) => item.id),
    ...bookmarkedIds,
  ]);

  const recommended = allMaterials
    .filter((item) => !excludedIds.has(item.id))
    .slice(0, 6);

  return {
    user: {
      firstName: fullName.split(/\s+/)[0],
      displayName: fullName,
    },

    stats: {
      activeBooks: inProgress.length,
      notesAndQuotes: annotations.length,
      offlineReady: downloads.filter((item) => item.status === "ready").length,

      // Historical reading activity is not currently stored.
      // We will implement this after adding reading activity tracking.
      readingStreakDays: 0,
    },

    counts: {
      inProgress: inProgress.length,
      favourites: favourites.length,
      bookmarks: payload.bookmarks.length,
    },

    currentlyReading,
    shelf,

    favourites,
    bookmarked,

    favouriteIds: favourites.map((item) => item.id),

    annotations,

    offline: {
      downloads,
    },

    recommended,

    lastSyncedAt: new Date().toISOString(),
  };
}
