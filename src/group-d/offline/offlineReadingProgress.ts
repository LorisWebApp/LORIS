import type { OfflineReadingProgress } from "../types/models";
import { getReadingProgress, saveReadingProgress } from "./indexedDB";
import { queueOfflineChange } from "./sync";

/**
 * Thrown when progress was saved locally but could not be queued for sync.
 * The local IndexedDB copy is kept.
 */
export class OfflineProgressQueueError extends Error {
  readonly cause: unknown;

  constructor(message: string, cause: unknown) {
    super(message);
    this.name = "OfflineProgressQueueError";
    this.cause = cause;
  }
}

function requireNonEmpty(value: unknown, label: string): void {
  if (typeof value !== "string" || value.trim() === "") {
    throw new Error(`${label} must be a non-empty string.`);
  }
}

function validateProgress(progress: OfflineReadingProgress): void {
  requireNonEmpty(progress.ownerUserId, "ownerUserId");
  requireNonEmpty(progress.materialId, "materialId");

  if (!progress.location || typeof progress.location !== "object") {
    throw new Error("location must be a valid object.");
  }

  const { page, chapter, epubCfi } = progress.location;

  if (page !== undefined && (!Number.isInteger(page) || page < 1)) {
    throw new Error("location.page must be a positive integer when provided.");
  }
  if (chapter !== undefined) {
    requireNonEmpty(chapter, "location.chapter");
  }
  if (epubCfi !== undefined) {
    requireNonEmpty(epubCfi, "location.epubCfi");
  }

  const { percentage } = progress;
  if (
    percentage !== undefined &&
    (!Number.isFinite(percentage) || percentage < 0 || percentage > 100)
  ) {
    throw new Error("percentage must be between 0 and 100 when provided.");
  }

  if (
    typeof progress.updatedAt !== "string" ||
    Number.isNaN(Date.parse(progress.updatedAt))
  ) {
    throw new Error("updatedAt must be a valid date string.");
  }
}

export async function getOfflineReadingProgress(
  ownerUserId: string,
  materialId: string
): Promise<OfflineReadingProgress | undefined> {
  requireNonEmpty(ownerUserId, "ownerUserId");
  requireNonEmpty(materialId, "materialId");

  return getReadingProgress(ownerUserId, materialId);
}

export async function saveOfflineReadingProgress(
  progress: OfflineReadingProgress
): Promise<void> {
  validateProgress(progress);

  // 1. Save locally first. If this fails, nothing is queued.
  await saveReadingProgress(progress);

  // 2. Queue for sync. queueOfflineChange() handles duplicate prevention.
  try {
    await queueOfflineChange({
      entity: "reading-progress",
      action: "upsert",
      materialId: progress.materialId,
      payload: {
        ownerUserId: progress.ownerUserId,
        materialId: progress.materialId,
        location: { ...progress.location },
        percentage: progress.percentage,
        updatedAt: progress.updatedAt,
      },
    });
  } catch (error) {
    throw new OfflineProgressQueueError(
      "Reading progress was saved locally but could not be queued for sync. " +
        "The local copy was kept.",
      error
    );
  }
}