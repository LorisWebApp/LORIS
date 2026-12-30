import type {
  LocalAnnotationRecord,
  LocalProgressRecord,
  OfflineMaterialRecord,
  SyncOperation,
} from "../types/models";

const DB_NAME = "loris-offline";
/** v2 adds the annotations + progress stores and a queue index on ownerUserId. Existing data is kept. */
const DB_VERSION = 2;
const MATERIALS_STORE = "materials";
const SYNC_STORE = "sync-queue";
const ANNOTATIONS_STORE = "annotations";
const PROGRESS_STORE = "progress";

let databasePromise: Promise<IDBDatabase> | undefined;

function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("IndexedDB request failed."));
  });
}

function transactionDone(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error ?? new Error("IndexedDB transaction failed."));
    transaction.onabort = () => reject(transaction.error ?? new Error("IndexedDB transaction aborted."));
  });
}

export function openLorisDatabase(): Promise<IDBDatabase> {
  if (typeof indexedDB === "undefined") {
    return Promise.reject(new Error("IndexedDB is not available in this browser."));
  }

  if (!databasePromise) {
    databasePromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);

      request.onupgradeneeded = () => {
        const db = request.result;
        const upgrade = request.transaction;

        if (!db.objectStoreNames.contains(MATERIALS_STORE)) {
          const materials = db.createObjectStore(MATERIALS_STORE, { keyPath: "metadata.id" });
          materials.createIndex("savedAt", "metadata.savedAt");
          materials.createIndex("ownerUserId", "metadata.ownerUserId");
        }

        if (!db.objectStoreNames.contains(SYNC_STORE)) {
          const queue = db.createObjectStore(SYNC_STORE, { keyPath: "operationId" });
          queue.createIndex("createdAt", "createdAt");
          queue.createIndex("status", "status");
          queue.createIndex("ownerUserId", "ownerUserId");
        } else if (upgrade) {
          const queue = upgrade.objectStore(SYNC_STORE);
          if (!queue.indexNames.contains("ownerUserId")) queue.createIndex("ownerUserId", "ownerUserId");
        }

        if (!db.objectStoreNames.contains(ANNOTATIONS_STORE)) {
          const annotations = db.createObjectStore(ANNOTATIONS_STORE, { keyPath: "id" });
          annotations.createIndex("ownerUserId", "ownerUserId");
          annotations.createIndex("materialId", "materialId");
        }

        if (!db.objectStoreNames.contains(PROGRESS_STORE)) {
          const progress = db.createObjectStore(PROGRESS_STORE, { keyPath: "key" });
          progress.createIndex("ownerUserId", "ownerUserId");
        }
      };

      request.onsuccess = () => {
        const db = request.result;
        // Let a newer tab upgrade the schema instead of blocking it forever.
        db.onversionchange = () => { db.close(); databasePromise = undefined; };
        resolve(db);
      };
      request.onerror = () => {
        databasePromise = undefined;
        reject(request.error ?? new Error("Could not open LORIS IndexedDB."));
      };
      request.onblocked = () => {
        console.warn("LORIS database upgrade is blocked by another open tab.");
      };
    });
  }

  return databasePromise;
}

/* ------------------------------ materials ------------------------------ */

export async function putMaterial(record: OfflineMaterialRecord): Promise<void> {
  const db = await openLorisDatabase();
  const tx = db.transaction(MATERIALS_STORE, "readwrite");
  tx.objectStore(MATERIALS_STORE).put(record);
  await transactionDone(tx);
}

export async function getMaterial(id: string): Promise<OfflineMaterialRecord | undefined> {
  const db = await openLorisDatabase();
  const tx = db.transaction(MATERIALS_STORE, "readonly");
  const result = await requestToPromise<OfflineMaterialRecord | undefined>(
    tx.objectStore(MATERIALS_STORE).get(id)
  );
  await transactionDone(tx);
  return result;
}

export async function getAllMaterials(): Promise<OfflineMaterialRecord[]> {
  const db = await openLorisDatabase();
  const tx = db.transaction(MATERIALS_STORE, "readonly");
  const result = await requestToPromise<OfflineMaterialRecord[]>(
    tx.objectStore(MATERIALS_STORE).getAll()
  );
  await transactionDone(tx);
  return result;
}

export async function deleteMaterial(id: string): Promise<void> {
  const db = await openLorisDatabase();
  const tx = db.transaction(MATERIALS_STORE, "readwrite");
  tx.objectStore(MATERIALS_STORE).delete(id);
  await transactionDone(tx);
}

/* ----------------------------- sync queue ------------------------------ */

export async function putSyncOperation(operation: SyncOperation): Promise<void> {
  const db = await openLorisDatabase();
  const tx = db.transaction(SYNC_STORE, "readwrite");
  tx.objectStore(SYNC_STORE).put(operation);
  await transactionDone(tx);
}

async function readAllOperations(): Promise<SyncOperation[]> {
  const db = await openLorisDatabase();
  const tx = db.transaction(SYNC_STORE, "readonly");
  const result = await requestToPromise<SyncOperation[]>(tx.objectStore(SYNC_STORE).getAll());
  await transactionDone(tx);
  return result.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

/** Pending operations in creation order. Pass the signed-in user id to see only their own. */
export async function getPendingSyncOperations(ownerUserId?: string): Promise<SyncOperation[]> {
  const all = await readAllOperations();
  return all.filter(
    (operation) =>
      operation.status === "pending" && (ownerUserId === undefined || operation.ownerUserId === ownerUserId)
  );
}

export async function getAllSyncOperations(ownerUserId?: string): Promise<SyncOperation[]> {
  const all = await readAllOperations();
  return ownerUserId === undefined ? all : all.filter((operation) => operation.ownerUserId === ownerUserId);
}

export async function updateSyncOperation(operation: SyncOperation): Promise<void> {
  const db = await openLorisDatabase();
  const tx = db.transaction(SYNC_STORE, "readwrite");
  tx.objectStore(SYNC_STORE).put(operation);
  await transactionDone(tx);
}

export async function deleteSyncOperation(operationId: string): Promise<void> {
  const db = await openLorisDatabase();
  const tx = db.transaction(SYNC_STORE, "readwrite");
  tx.objectStore(SYNC_STORE).delete(operationId);
  await transactionDone(tx);
}

/* ------------------------ annotations (local copy) ----------------------- */

export async function getAnnotationsForUser(
  ownerUserId: string,
  entity?: LocalAnnotationRecord["entity"],
  materialId?: string
): Promise<LocalAnnotationRecord[]> {
  const db = await openLorisDatabase();
  const tx = db.transaction(ANNOTATIONS_STORE, "readonly");
  const rows = await requestToPromise<LocalAnnotationRecord[]>(
    tx.objectStore(ANNOTATIONS_STORE).index("ownerUserId").getAll(ownerUserId)
  );
  await transactionDone(tx);
  return rows.filter(
    (row) => (!entity || row.entity === entity) && (!materialId || row.materialId === materialId)
  );
}

export async function getAnnotation(id: string): Promise<LocalAnnotationRecord | undefined> {
  const db = await openLorisDatabase();
  const tx = db.transaction(ANNOTATIONS_STORE, "readonly");
  const row = await requestToPromise<LocalAnnotationRecord | undefined>(tx.objectStore(ANNOTATIONS_STORE).get(id));
  await transactionDone(tx);
  return row;
}

export async function putAnnotations(rows: LocalAnnotationRecord[]): Promise<void> {
  if (rows.length === 0) return;
  const db = await openLorisDatabase();
  const tx = db.transaction(ANNOTATIONS_STORE, "readwrite");
  const store = tx.objectStore(ANNOTATIONS_STORE);
  for (const row of rows) store.put(row);
  await transactionDone(tx);
}

export async function deleteAnnotations(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  const db = await openLorisDatabase();
  const tx = db.transaction(ANNOTATIONS_STORE, "readwrite");
  const store = tx.objectStore(ANNOTATIONS_STORE);
  for (const id of ids) store.delete(id);
  await transactionDone(tx);
}

/**
 * Writes the local annotation and its queued sync operation in ONE transaction, so a change can
 * never exist locally without being queued (or the reverse). `dropOperationsFor` removes older
 * queued operations for the same annotation (used when an unsynced create is deleted again).
 */
export async function commitAnnotationChange(input: {
  record?: LocalAnnotationRecord;
  removeRecordId?: string;
  operation?: SyncOperation;
  dropOperationsForAnnotationId?: string;
}): Promise<void> {
  const db = await openLorisDatabase();
  const tx = db.transaction([ANNOTATIONS_STORE, SYNC_STORE], "readwrite");
  const annotations = tx.objectStore(ANNOTATIONS_STORE);
  const queue = tx.objectStore(SYNC_STORE);

  if (input.dropOperationsForAnnotationId) {
    const all = await requestToPromise<SyncOperation[]>(queue.getAll());
    for (const operation of all) {
      if (operation.payload.id === input.dropOperationsForAnnotationId) queue.delete(operation.operationId);
    }
  }
  if (input.removeRecordId) annotations.delete(input.removeRecordId);
  if (input.record) annotations.put(input.record);
  if (input.operation) queue.put(input.operation);

  await transactionDone(tx);
}

/* ---------------------------- reading progress --------------------------- */

export const progressKey = (ownerUserId: string, materialId: string): string => `${ownerUserId}:${materialId}`;

export async function getProgress(ownerUserId: string, materialId: string): Promise<LocalProgressRecord | undefined> {
  const db = await openLorisDatabase();
  const tx = db.transaction(PROGRESS_STORE, "readonly");
  const row = await requestToPromise<LocalProgressRecord | undefined>(
    tx.objectStore(PROGRESS_STORE).get(progressKey(ownerUserId, materialId))
  );
  await transactionDone(tx);
  return row;
}

export async function getAllProgressForUser(ownerUserId: string): Promise<LocalProgressRecord[]> {
  const db = await openLorisDatabase();
  const tx = db.transaction(PROGRESS_STORE, "readonly");
  const rows = await requestToPromise<LocalProgressRecord[]>(
    tx.objectStore(PROGRESS_STORE).index("ownerUserId").getAll(ownerUserId)
  );
  await transactionDone(tx);
  return rows;
}

export async function putProgress(row: LocalProgressRecord): Promise<void> {
  const db = await openLorisDatabase();
  const tx = db.transaction(PROGRESS_STORE, "readwrite");
  tx.objectStore(PROGRESS_STORE).put(row);
  await transactionDone(tx);
}

/**
 * Saves the newest position and replaces any not-yet-sent progress operation for the same
 * material, in one transaction. Only the latest position matters, so this keeps the queue small
 * and prevents duplicate progress rows.
 */
export async function commitProgressChange(row: LocalProgressRecord, operation: SyncOperation): Promise<void> {
  const db = await openLorisDatabase();
  const tx = db.transaction([PROGRESS_STORE, SYNC_STORE], "readwrite");
  const queue = tx.objectStore(SYNC_STORE);
  const all = await requestToPromise<SyncOperation[]>(queue.getAll());
  for (const existing of all) {
    if (
      existing.entity === "reading-progress" &&
      existing.status === "pending" &&
      existing.materialId === row.materialId &&
      existing.ownerUserId === row.ownerUserId
    ) {
      queue.delete(existing.operationId);
    }
  }
  tx.objectStore(PROGRESS_STORE).put(row);
  queue.put(operation);
  await transactionDone(tx);
}

/* ------------------------------ account safety --------------------------- */

/**
 * Removes the downloaded files of one user. It deliberately KEEPS that user's queued changes,
 * local notes/highlights/bookmarks and progress: those are tagged with their owner, are never
 * shown to or sent by another account, and are still needed to reach the server.
 */
export async function clearUserData(ownerUserId: string): Promise<void> {
  const materials = await getAllMaterials();
  const db = await openLorisDatabase();
  const tx = db.transaction(MATERIALS_STORE, "readwrite");
  const store = tx.objectStore(MATERIALS_STORE);
  for (const material of materials) {
    if (material.metadata.ownerUserId === ownerUserId) store.delete(material.metadata.id);
  }
  await transactionDone(tx);
}
