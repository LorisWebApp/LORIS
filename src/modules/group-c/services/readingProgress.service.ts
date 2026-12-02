import { supabase } from "../../../services/supabase";
import type { SavedProgress } from "../types/reader.types";
import {
  getLocalProgress,
  getOfflineUserId,
  saveProgressLocally,
} from "../../../group-d/offline/annotationStore";
import { flushOfflineChanges, refreshSyncCounts } from "../../../group-d/offline/syncManager";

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

/**
 * Returns the current browser's local date as YYYY-MM-DD.
 * This ensures reading activity is recorded using the reader's local day.
 */
function getLocalActivityDate(): string {
  const now = new Date();

  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");

  return `${year}-${month}-${day}`;
}

/**
 * Records that the user read today.
 *
 * The unique constraint on (user_id, activity_date)
 * prevents multiple activity records for the same day.
 */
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

  if (error) {
    throw error;
  }
}

export const readingProgressService = {
  /**
   * Latest position: an unsynced local position always wins (it is newer than the server copy);
   * otherwise the server copy is used when reachable, falling back to the device copy offline.
   */
  async get(materialId: string): Promise<SavedProgress | null> {
    if (!materialId.trim()) return null;

    const userId = await currentUserId();
    const local = await getLocalProgress(userId, materialId).catch(() => undefined);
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

    if (local && local.syncStatus !== "synced") return fromLocal();
    if (typeof navigator !== "undefined" && !navigator.onLine) return fromLocal();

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

  /** Saves to IndexedDB + the sync queue first (works offline), then syncs when online. */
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
      // Reading-day streak is a best-effort online extra; failing it never loses progress.
      void recordReadingActivity(userId).catch(() => undefined);
      void flushOfflineChanges(userId);
    }
  },
};
