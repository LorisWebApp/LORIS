import type { SyncEntity, SyncOperation, SyncResponse } from "../types/models";
import {
  deleteSyncOperation,
  getAllSyncOperations,
  getPendingSyncOperations,
  putSyncOperation,
  updateSyncOperation,
} from "./indexedDB";

/** After this many failed attempts an operation stops retrying automatically and waits for the user. */
export const MAX_AUTOMATIC_ATTEMPTS = 8;

export interface QueueChangeInput {
  entity: SyncEntity;
  action: "upsert" | "delete";
  materialId: string;
  payload: Record<string, unknown>;
  ownerUserId?: string;
}

export interface SyncSender {
  (operations: SyncOperation[]): Promise<SyncResponse>;
}

export interface SyncOptions {
  /** Only operations created by this user are sent. Always pass it from the signed-in session. */
  ownerUserId?: string;
  /** Called after each operation's outcome is stored, so local records can be updated. */
  onSettled?: (operation: SyncOperation, status: "synced" | "conflict" | "forbidden" | "failed") => Promise<void>;
}

export function buildSyncOperation(input: QueueChangeInput): SyncOperation {
  const now = new Date().toISOString();
  return {
    operationId: crypto.randomUUID(),
    entity: input.entity,
    action: input.action,
    materialId: input.materialId,
    payload: input.payload,
    clientUpdatedAt: now,
    attempts: 0,
    createdAt: now,
    status: "pending",
    ownerUserId: input.ownerUserId,
  };
}

export async function queueOfflineChange(input: QueueChangeInput): Promise<string> {
  const operation = buildSyncOperation(input);
  await putSyncOperation(operation);
  return operation.operationId;
}

/**
 * Sends one batch of pending operations. A queued operation is removed ONLY after the server
 * reports it as synced; conflicts, denials and errors keep it (and the local data) on the device.
 */
export async function syncPendingChanges(
  sender: SyncSender,
  batchSize = 25,
  options: SyncOptions = {}
): Promise<{ synced: number; conflicts: number; forbidden: number; failed: number }> {
  if (!navigator.onLine) {
    throw new Error("LORIS is offline. Pending changes will sync when connectivity returns.");
  }

  const pending = (await getPendingSyncOperations(options.ownerUserId)).filter(
    (operation) => operation.attempts < MAX_AUTOMATIC_ATTEMPTS
  );
  const batch = pending.slice(0, Math.max(1, batchSize));

  if (batch.length === 0) {
    return { synced: 0, conflicts: 0, forbidden: 0, failed: 0 };
  }

  let response: SyncResponse;
  try {
    response = await sender(batch);
  } catch (error) {
    // Network drop / server unreachable: everything stays pending and is retried later.
    for (const operation of batch) {
      await updateSyncOperation({
        ...operation,
        attempts: operation.attempts + 1,
        lastError: error instanceof Error ? error.message : "Unknown sync error",
      });
    }
    throw error;
  }

  const counts = { synced: 0, conflicts: 0, forbidden: 0, failed: 0 };
  const resultsById = new Map(response.results.map((result) => [result.operationId, result]));

  for (const operation of batch) {
    const result = resultsById.get(operation.operationId);

    if (!result || result.status === "failed") {
      counts.failed += 1;
      const attempts = operation.attempts + 1;
      await updateSyncOperation({
        ...operation,
        attempts,
        status: attempts >= MAX_AUTOMATIC_ATTEMPTS ? "failed" : "pending",
        lastError: result?.message ?? "The server did not return a result for this operation.",
      });
      await options.onSettled?.(operation, "failed");
      continue;
    }

    if (result.status === "synced") {
      counts.synced += 1;
      await deleteSyncOperation(operation.operationId);
      await options.onSettled?.(operation, "synced");
    } else if (result.status === "conflict") {
      counts.conflicts += 1;
      await updateSyncOperation({
        ...operation,
        status: "failed",
        attempts: operation.attempts + 1,
        lastError: result.message ?? "A sync conflict requires resolution.",
      });
      await options.onSettled?.(operation, "conflict");
    } else if (result.status === "forbidden") {
      counts.forbidden += 1;
      await updateSyncOperation({
        ...operation,
        status: "failed",
        attempts: operation.attempts + 1,
        lastError: result.message ?? "The server denied this change.",
      });
      await options.onSettled?.(operation, "forbidden");
    }
  }

  return counts;
}

/** Operations that need the user (conflicts, denials, retries exhausted) for one account. */
export async function getFailedOperations(ownerUserId: string): Promise<SyncOperation[]> {
  return (await getAllSyncOperations(ownerUserId)).filter((operation) => operation.status === "failed");
}

/** Puts failed operations back in the queue (manual "Retry"). */
export async function retryFailedOperations(ownerUserId: string): Promise<number> {
  const failed = await getFailedOperations(ownerUserId);
  for (const operation of failed) {
    // New operationId: the server replays cached results per operationId, so a retry must be a fresh request.
    await deleteSyncOperation(operation.operationId);
    await putSyncOperation({ ...operation, operationId: crypto.randomUUID(), status: "pending", attempts: 0, lastError: undefined });
  }
  return failed.length;
}

/** "Keep my version": re-queues conflicting operations so the server accepts the local change. */
export async function keepLocalForConflicts(ownerUserId: string): Promise<number> {
  const failed = await getFailedOperations(ownerUserId);
  for (const operation of failed) {
    await deleteSyncOperation(operation.operationId);
    await putSyncOperation({
      ...operation,
      operationId: crypto.randomUUID(),
      status: "pending",
      attempts: 0,
      force: true,
      clientUpdatedAt: new Date().toISOString(),
      lastError: undefined,
    });
  }
  return failed.length;
}
