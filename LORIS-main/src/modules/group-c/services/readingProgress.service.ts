import { supabase } from "../../../services/supabase";
import type { SavedProgress } from "../types/reader.types";

import {
  getLocalProgress,
  getOfflineUserId,
  saveProgressLocally,
} from "../../../group-d/offline/annotationStore";

import {
  flushOfflineChanges,
  refreshSyncCounts,
} from "../../../group-d/offline/syncManager";

export interface ReadingHistoryItem {
  materialId: string;
  title: string;
  author: string;
  format: string;
  coverUrl: string | null;
  page: number;
  totalPages: number;
  percent: number;
  completed: boolean;
  updatedAt: string;
}

function validate(progress: SavedProgress) {
  if (
    !progress.materialId ||
    !Number.isInteger(progress.page) ||
    !Number.isInteger(progress.totalPages) ||
    progress.totalPages < 1 ||
    progress.page < 1 ||
    progress.page > progress.totalPages ||
    progress.percent < 0 ||
    progress.percent > 100
  ) {
    throw new Error("The reading progress information is invalid.");
  }
}

async function currentUserId(): Promise<string> {
  const id = await getOfflineUserId();

  if (!id) {
    throw new Error("Sign in to save reading progress.");
  }

  return id;
}

function getLocalActivityDate(): string {
  const now = new Date();

  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");

  return `${year}-${month}-${day}`;
}

async function recordReadingActivity(userId: string): Promise<void> {
  const { error } = await supabase.from("reading_activity").upsert(
    {
      user_id: userId,
      activity_date: getLocalActivityDate(),
    },
    {
      onConflict: "user_id,activity_date",
      ignoreDuplicates: true,
    },
  );

  if (error) throw error;
}

function formatMaterialType(fileType: string | null | undefined): string {
  const type = (fileType ?? "").toLowerCase();

  if (type.includes("epub")) return "EPUB";
  if (type.includes("pdf")) return "PDF";
  if (type.includes("mp3") || type.includes("audio")) return "MP3";
  if (type.includes("mp4") || type.includes("video")) return "MP4";
  if (type.includes("ppt") || type.includes("presentation")) return "PPTX";
  if (type.includes("doc") || type.includes("word")) return "DOCX";

  return fileType?.toUpperCase() || "MATERIAL";
}

export const readingProgressService = {
  /**
   * Records that the signed-in user opened reading material today.
   * Multiple opens on the same date count as one streak day.
   */
  async markActivity(): Promise<void> {
    const userId = await currentUserId();
    await recordReadingActivity(userId);
  },

  /**
   * Retrieves the most recent reading position.
   * Unsynced local progress takes priority over server progress.
   */
  async get(materialId: string): Promise<SavedProgress | null> {
    if (!materialId.trim()) return null;

    const userId = await currentUserId();

    const local = await getLocalProgress(userId, materialId).catch(
      () => undefined,
    );

    const fromLocal = (): SavedProgress | null =>
      local
        ? {
            materialId,
            page: local.page,
            totalPages: local.totalPages,
            percent: local.percent,
            completed: local.completed,
            updatedAt: local.updatedAt,
          }
        : null;

    if (local && local.syncStatus !== "synced") {
      return fromLocal();
    }

    if (typeof navigator !== "undefined" && !navigator.onLine) {
      return fromLocal();
    }

    const { data, error } = await supabase
      .from("reading_progress")
      .select("*")
      .eq("user_id", userId)
      .eq("material_id", materialId)
      .maybeSingle();

    if (error) {
      if (local) return fromLocal();
      throw error;
    }

    if (!data) return fromLocal();

    return {
      materialId: data.material_id,
      page: data.current_page,
      totalPages: data.total_pages ?? 1,
      percent: Number(data.progress_percentage),
      completed: data.completed,
      updatedAt: data.updated_at,
    };
  },

  /**
   * Retrieves the user's reading history.
   */
  async listHistory(): Promise<ReadingHistoryItem[]> {
    const userId = await currentUserId();

    const { data: progressRows, error: progressError } = await supabase
      .from("reading_progress")
      .select(
        "material_id, current_page, total_pages, progress_percentage, completed, updated_at",
      )
      .eq("user_id", userId)
      .order("updated_at", { ascending: false });

    if (progressError) throw progressError;
    if (!progressRows?.length) return [];

    const materialIds = [
      ...new Set(
        progressRows
          .map((row) => row.material_id)
          .filter((id): id is string => Boolean(id)),
      ),
    ];

    if (!materialIds.length) return [];

    const { data: materials, error: materialsError } = await supabase
      .from("materials")
      .select("id, title, author, file_type, image_url")
      .in("id", materialIds);

    if (materialsError) throw materialsError;

    const materialMap = new Map(
      (materials ?? []).map((material) => [material.id, material]),
    );

    return progressRows
      .filter((progress) => materialMap.has(progress.material_id))
      .map((progress) => {
        const material = materialMap.get(progress.material_id)!;

        return {
          materialId: progress.material_id,
          title: material.title ?? "Untitled material",
          author: material.author ?? "Unknown author",
          format: formatMaterialType(material.file_type),
          coverUrl: material.image_url ?? null,
          page: progress.current_page ?? 1,
          totalPages: progress.total_pages ?? 1,
          percent: Math.round(Number(progress.progress_percentage) || 0),
          completed: Boolean(progress.completed),
          updatedAt: progress.updated_at ?? new Date().toISOString(),
        };
      });
  },

  /** Removes only the authenticated user's progress row, never the material. */
  async removeHistoryEntry(materialId: string): Promise<void> {
    const userId = await currentUserId();
    const { error } = await supabase
      .from("reading_progress")
      .delete()
      .eq("user_id", userId)
      .eq("material_id", materialId);

    if (error) throw error;
  },

  /** Clears only the authenticated user's reading progress. */
  async clearHistory(): Promise<void> {
    const userId = await currentUserId();
    const { error } = await supabase
      .from("reading_progress")
      .delete()
      .eq("user_id", userId);

    if (error) throw error;
  },

  /**
   * Saves to IndexedDB first, then syncs when online.
   */
  async save(progress: SavedProgress, locator?: string): Promise<void> {
    validate(progress);

    const userId = await currentUserId();

    await saveProgressLocally({
      userId,
      materialId: progress.materialId,
      page: progress.page,
      totalPages: progress.totalPages,
      percent: progress.percent,
      completed: progress.completed,
      locator,
    });

    void refreshSyncCounts(userId);

    if (typeof navigator !== "undefined" && navigator.onLine) {
      void recordReadingActivity(userId).catch(() => undefined);
      void flushOfflineChanges(userId);
    }
  },
};
