import { lorisApi } from "../../integration/loris";
import { getAllSyncOperations } from "./indexedDB";
import { markAnnotationOutcome, markProgressOutcome } from "./annotationStore";
import { keepLocalForConflicts, retryFailedOperations, syncPendingChanges } from "./sync";

/**
 * Single place that flushes the offline queue to POST /api/offline/sync.
 * - One flush at a time (re-entrant calls share the running one), so batches never overlap.
 * - Only the signed-in user's operations are sent.
 * - Interrupted flushes lose nothing: operations are removed only after the server confirms them.
 */

export interface SyncStatus {
  syncing: boolean;
  pending: number;
  failed: number;
  lastSyncedAt: string | null;
  lastError: string | null;
}

let status: SyncStatus = { syncing: false, pending: 0, failed: 0, lastSyncedAt: null, lastError: null };
const listeners = new Set<() => void>();
let running: Promise<void> | null = null;

function setStatus(next: Partial<SyncStatus>): void {
  status = { ...status, ...next };
  listeners.forEach((listener) => listener());
}

export const subscribeSyncStatus = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};
export const getSyncStatus = (): SyncStatus => status;

export async function refreshSyncCounts(userId: string | null): Promise<void> {
  if (!userId) { setStatus({ pending: 0, failed: 0 }); return; }
  try {
    const operations = await getAllSyncOperations(userId);
    setStatus({
      pending: operations.filter((operation) => operation.status === "pending").length,
      failed: operations.filter((operation) => operation.status === "failed").length,
    });
  } catch {
    /* IndexedDB unavailable: leave counts unchanged */
  }
}

export function flushOfflineChanges(userId: string | null): Promise<void> {
  if (!userId || !navigator.onLine) return Promise.resolve();
  if (running) return running;

  running = (async () => {
    setStatus({ syncing: true, lastError: null });
    try {
      // Drain the queue in batches; stop when nothing is left or a batch makes no progress.
      for (let round = 0; round < 40; round += 1) {
        const result = await syncPendingChanges(lorisApi.sendSyncBatch, 25, {
          ownerUserId: userId,
          onSettled: async (operation, outcome) => {
            if (operation.entity === "reading-progress") await markProgressOutcome(operation, outcome);
            else await markAnnotationOutcome(operation, outcome);
          },
        });
        if (result.synced + result.conflicts + result.forbidden === 0) break;
      }
      setStatus({ lastSyncedAt: new Date().toISOString() });
    } catch (error) {
      setStatus({ lastError: error instanceof Error ? error.message : "Sync failed." });
    } finally {
      setStatus({ syncing: false });
      await refreshSyncCounts(userId);
      running = null;
    }
  })();
  return running;
}

export async function retryFailedAndFlush(userId: string): Promise<void> {
  await retryFailedOperations(userId);
  await flushOfflineChanges(userId);
}

export async function keepMyChangesAndFlush(userId: string): Promise<void> {
  await keepLocalForConflicts(userId);
  await flushOfflineChanges(userId);
}
