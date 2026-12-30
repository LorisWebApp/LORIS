export type MaterialId = string;

export interface OfflineMaterialMetadata {
  id: MaterialId;
  title: string;
  author?: string;
  category?: string;
  fileName: string;
  mimeType: string;
  fileSize: number;
  sourceUrl?: string;
  savedAt: string;
  lastOpenedAt?: string;
  /** Server-issued timestamp after which offline access must be denied. */
  offlineAllowedUntil: string;
  organisationId?: string;
  ownerUserId: string;
  /** Optional display fields used by the Offline Library UI. */
  coverUrl?: string;
  pageCount?: number;
  durationSeconds?: number;
  /** Short reading/listening status supplied by Group C, e.g. "Page 42 of 248". */
  progressLabel?: string;
}

export interface OfflineMaterialRecord {
  metadata: OfflineMaterialMetadata;
  fileBlob: Blob;
}

export type SyncEntity = "bookmark" | "note" | "highlight" | "reading-progress";

export interface SyncOperation {
  operationId: string;
  entity: SyncEntity;
  action: "upsert" | "delete";
  materialId: MaterialId;
  payload: Record<string, unknown>;
  clientUpdatedAt: string;
  attempts: number;
  createdAt: string;
  status: "pending" | "failed";
  lastError?: string;
  /**
   * Supabase user id that created the change. The queue is shared by every account that
   * signs in on this device, so a flush only ever sends operations owned by the signed-in user.
   * The server still derives the user from the bearer token and ignores this value.
   */
  ownerUserId?: string;
  /** Set by "keep my version" after a conflict so the server accepts the local change. */
  force?: boolean;
}

export type AnnotationEntity = "bookmark" | "note" | "highlight";
export type LocalSyncStatus = "pending" | "synced" | "failed";

/** A bookmark, note or highlight stored on this device (IndexedDB), owned by one user. */
export interface LocalAnnotationRecord {
  /** Annotation UUID. Also the primary key of the server row, so replays never duplicate. */
  id: string;
  entity: AnnotationEntity;
  ownerUserId: string;
  materialId: MaterialId;
  /** The Group C record (Bookmark | Note | Highlight) exactly as the reader uses it. */
  data: Record<string, unknown>;
  syncStatus: LocalSyncStatus;
  /** True once the server has (or is known to have) a row with this id. */
  serverKnown: boolean;
  /** Tombstone: hidden from the UI, kept until the server confirms the delete. */
  deleted: boolean;
  updatedAt: string;
  lastError?: string;
}

/** Latest reading position for one user and material (IndexedDB key: `${userId}:${materialId}`). */
export interface LocalProgressRecord {
  key: string;
  ownerUserId: string;
  materialId: MaterialId;
  page: number;
  totalPages: number;
  percent: number;
  completed: boolean;
  /** Exact in-chapter position for EPUB (an EPUB CFI). Local only; the server stores page/chapter. */
  locator?: string;
  updatedAt: string;
  syncStatus: LocalSyncStatus;
}

export interface OfflinePermission {
  allowed: boolean;
  reason?: string;
  offlineAllowedUntil?: string;
  validatedAt?: string;
}

export interface SyncOperationResult {
  operationId: string;
  status: "synced" | "conflict" | "forbidden" | "failed";
  message?: string;
}

export interface SyncResponse {
  results: SyncOperationResult[];
}
