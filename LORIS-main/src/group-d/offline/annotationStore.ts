import { supabase } from "../../services/supabase";
import type {
  AnnotationEntity,
  LocalAnnotationRecord,
  LocalProgressRecord,
  SyncOperation,
} from "../types/models";
import {
  commitAnnotationChange,
  commitProgressChange,
  deleteAnnotations,
  deleteSyncOperation,
  getAllSyncOperations,
  getAnnotation,
  getAnnotationsForUser,
  getProgress,
  progressKey,
  putAnnotations,
  putProgress,
} from "./indexedDB";
import { buildSyncOperation } from "./sync";

/**
 * Local-first store for bookmarks, notes, highlights and reading progress.
 * Every change is written to IndexedDB together with its queued sync operation, then pushed to the
 * server by syncManager. Nothing is removed locally until the server confirms it.
 */

const LAST_USER_KEY = "loris.offline.lastUserId";

/** Signed-in user id. Works offline: supabase-js reads the stored session, with a cached id as fallback. */
export async function getOfflineUserId(): Promise<string | null> {
  try {
    const { data } = await supabase.auth.getSession();
    const id = data.session?.user.id;
    if (id) {
      try { localStorage.setItem(LAST_USER_KEY, id); } catch { /* storage unavailable */ }
      return id;
    }
  } catch {
    /* fall through to the cached id */
  }
  if (typeof navigator !== "undefined" && !navigator.onLine) {
    try { return localStorage.getItem(LAST_USER_KEY); } catch { return null; }
  }
  return null;
}

/** Call on sign-out so the cached id can never be reused by the next account. */
export function forgetOfflineUser(): void {
  try { localStorage.removeItem(LAST_USER_KEY); } catch { /* storage unavailable */ }
}

/* ------------------------------ annotations ------------------------------ */

export async function listLocalAnnotations(
  userId: string,
  entity: AnnotationEntity,
  materialId?: string
): Promise<Record<string, unknown>[]> {
  const rows = await getAnnotationsForUser(userId, entity, materialId);
  return rows
    .filter((row) => !row.deleted)
    .map((row) => row.data)
    .sort((a, b) => String(b.createdAt ?? "").localeCompare(String(a.createdAt ?? "")));
}

export async function saveAnnotationLocally(input: {
  userId: string;
  entity: AnnotationEntity;
  data: Record<string, unknown> & { id: string; materialId: string };
  /** Server column payload (bookmark_name, note_content, highlighted_text, page_number, location_data...). */
  payload: Record<string, unknown>;
}): Promise<void> {
  const existing = await getAnnotation(input.data.id);
  if (existing && existing.ownerUserId !== input.userId) {
    throw new Error("This annotation belongs to another account on this device.");
  }
  const now = new Date().toISOString();
  const record: LocalAnnotationRecord = {
    id: input.data.id,
    entity: input.entity,
    ownerUserId: input.userId,
    materialId: input.data.materialId,
    data: input.data,
    syncStatus: "pending",
    serverKnown: existing?.serverKnown ?? false,
    deleted: false,
    updatedAt: now,
  };
  const operation = buildSyncOperation({
    entity: input.entity,
    action: "upsert",
    materialId: input.data.materialId,
    payload: { ...input.payload, id: input.data.id },
    ownerUserId: input.userId,
  });
  await commitAnnotationChange({ record, operation });
}

/** Returns false when no local copy exists (the caller then deletes directly on the server). */
export async function removeAnnotationLocally(userId: string, id: string): Promise<boolean> {
  const existing = await getAnnotation(id);
  if (!existing || existing.ownerUserId !== userId) return false;

  if (!existing.serverKnown) {
    // Created offline and never synced: nothing exists on the server, so just forget it.
    await commitAnnotationChange({ removeRecordId: id, dropOperationsForAnnotationId: id });
    return true;
  }

  const operation = buildSyncOperation({
    entity: existing.entity,
    action: "delete",
    materialId: existing.materialId,
    payload: { id },
    ownerUserId: userId,
  });
  await commitAnnotationChange({
    record: { ...existing, deleted: true, syncStatus: "pending", updatedAt: new Date().toISOString() },
    operation,
    dropOperationsForAnnotationId: id, // a queued edit is pointless once the row is being deleted
  });
  return true;
}

/**
 * Merges what the server returned into the local copy without losing unsynced work:
 * rows with pending/failed local changes keep the local version; clean rows follow the server;
 * clean local rows the server no longer has were deleted elsewhere and are dropped.
 */
export async function reconcileServerAnnotations(
  userId: string,
  entity: AnnotationEntity,
  materialId: string | undefined,
  serverItems: Array<Record<string, unknown> & { id: string; materialId: string }>
): Promise<void> {
  const locals = await getAnnotationsForUser(userId, entity, materialId);
  const byId = new Map(locals.map((row) => [row.id, row]));
  const serverIds = new Set(serverItems.map((item) => item.id));
  const now = new Date().toISOString();

  const toPut: LocalAnnotationRecord[] = [];
  for (const item of serverItems) {
    const local = byId.get(item.id);
    if (local && (local.syncStatus !== "synced" || local.deleted)) continue;
    toPut.push({
      id: item.id, entity, ownerUserId: userId, materialId: item.materialId, data: item,
      syncStatus: "synced", serverKnown: true, deleted: false, updatedAt: now,
    });
  }
  const stale = locals
    .filter((row) => row.syncStatus === "synced" && row.serverKnown && !row.deleted && !serverIds.has(row.id))
    .map((row) => row.id);

  await putAnnotations(toPut);
  await deleteAnnotations(stale);
}

export async function markAnnotationOutcome(
  operation: SyncOperation,
  outcome: "synced" | "conflict" | "forbidden" | "failed"
): Promise<void> {
  const id = typeof operation.payload.id === "string" ? operation.payload.id : "";
  if (!id) return;
  const record = await getAnnotation(id);
  if (!record) return;

  if (outcome === "synced") {
    const remaining = (await getAllSyncOperations(record.ownerUserId)).filter(
      (item) => item.payload.id === id && item.operationId !== operation.operationId
    );
    if (remaining.length > 0) {
      // A newer local change is still queued; keep the record pending.
      if (operation.action === "upsert") await putAnnotations([{ ...record, serverKnown: true }]);
      return;
    }
    if (operation.action === "delete" || record.deleted) await deleteAnnotations([id]);
    else await putAnnotations([{ ...record, syncStatus: "synced", serverKnown: true, lastError: undefined }]);
    return;
  }

  if (outcome === "conflict" || outcome === "forbidden") {
    await putAnnotations([{
      ...record,
      syncStatus: "failed",
      lastError: outcome === "conflict"
        ? "The server has a newer version of this item."
        : "The server did not accept this change.",
    }]);
  }
  // "failed" = transient error: the operation stays pending and is retried.
}

/* ----------------------------- reading progress ---------------------------- */

export interface ProgressInput {
  userId: string;
  materialId: string;
  page: number;
  totalPages: number;
  percent: number;
  completed: boolean;
  locator?: string;
}

export async function saveProgressLocally(input: ProgressInput): Promise<void> {
  const now = new Date().toISOString();
  const record: LocalProgressRecord = {
    key: progressKey(input.userId, input.materialId),
    ownerUserId: input.userId,
    materialId: input.materialId,
    page: input.page,
    totalPages: input.totalPages,
    percent: input.percent,
    completed: input.completed,
    locator: input.locator,
    updatedAt: now,
    syncStatus: "pending",
  };
  const operation = buildSyncOperation({
    entity: "reading-progress",
    action: "upsert",
    materialId: input.materialId,
    payload: {
      current_page: input.page,
      total_pages: input.totalPages,
      progress_percentage: input.percent,
      completed: input.completed,
    },
    ownerUserId: input.userId,
  });
  await commitProgressChange(record, operation);
}

export const getLocalProgress = (userId: string, materialId: string) => getProgress(userId, materialId);

export async function markProgressOutcome(
  operation: SyncOperation,
  outcome: "synced" | "conflict" | "forbidden" | "failed"
): Promise<void> {
  if (!operation.ownerUserId) return;
  const record = await getProgress(operation.ownerUserId, operation.materialId);
  if (!record) return;

  if (outcome === "synced") {
    const remaining = (await getAllSyncOperations(operation.ownerUserId)).some(
      (item) =>
        item.entity === "reading-progress" && item.materialId === operation.materialId &&
        item.operationId !== operation.operationId
    );
    if (!remaining) await putProgress({ ...record, syncStatus: "synced" });
    return;
  }
  if (outcome === "conflict") {
    // The server already has a newer position (e.g. read on another device): that one wins.
    await deleteSyncOperation(operation.operationId);
    await putProgress({ ...record, syncStatus: "synced" });
  }
}
