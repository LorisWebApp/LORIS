import { supabase } from '../../../services/supabase';
import type { Bookmark, Highlight, Note } from '../types/reader.types';
import {
  forgetOfflineUser,
  getOfflineUserId,
  listLocalAnnotations,
  reconcileServerAnnotations,
  removeAnnotationLocally,
  saveAnnotationLocally,
} from '../../../group-d/offline/annotationStore';
import { flushOfflineChanges, refreshSyncCounts } from '../../../group-d/offline/syncManager';

export const newId = (): string => crypto.randomUUID();

export function clearUserCaches(): void {
  try {
    Object.keys(localStorage).filter((key) => key.startsWith('groupc.cache.') || key.startsWith('groupc.mock.'))
      .forEach((key) => localStorage.removeItem(key));
  } catch { /* browser storage may be unavailable */ }
}

type SupportedRecord = Bookmark | Note | Highlight;
type TableName = 'user_bookmarks' | 'user_notes' | 'user_highlights';

function tableFor(path: string): TableName {
  if (path.includes('bookmarks')) return 'user_bookmarks';
  if (path.includes('highlights')) return 'user_highlights';
  return 'user_notes';
}

function fromRow(row: Record<string, any>, table: TableName): SupportedRecord {
  const location = (row.location_data ?? {}) as Record<string, unknown>;
  const locator = location.locator && typeof location.locator === 'object' ? (location.locator as Record<string, unknown>) : undefined;
  const common = { id: row.id, materialId: row.material_id, materialTitle: row.material?.title ?? '', page: row.page_number ?? 1, createdAt: row.created_at, ...(locator ? { locator } : {}) };
  if (table === 'user_bookmarks') return { ...common, label: row.bookmark_name ?? '', updatedAt: row.created_at } as Bookmark;
  if (table === 'user_highlights') return { ...common, paragraph: typeof location.paragraph === 'number' ? location.paragraph : 0, start: typeof location.start === 'number' ? location.start : 0, end: typeof location.end === 'number' ? location.end : 0, text: row.highlighted_text, color: row.highlight_color ?? 'yellow' } as Highlight;
  return { ...common, text: row.note_content, quote: typeof location.quote === 'string' ? location.quote : undefined, updatedAt: row.updated_at } as Note;
}

function toRow(item: SupportedRecord, table: TableName, userId: string): Record<string, unknown> {
  const common = { id: item.id, user_id: userId, material_id: item.materialId, page_number: item.page };
  const locator = item.locator ? { locator: item.locator } : {};
  if (table === 'user_bookmarks') return { ...common, bookmark_name: (item as Bookmark).label, location_data: Object.keys(locator).length ? locator : null };
  if (table === 'user_highlights') {
    const h = item as Highlight;
    return { ...common, highlighted_text: h.text, highlight_color: h.color, location_data: { paragraph: h.paragraph, start: h.start, end: h.end, ...locator } };
  }
  const n = item as Note;
  return { ...common, note_title: n.materialTitle || null, note_content: n.text, location_data: { quote: n.quote ?? null, ...locator } };
}

const ENTITY_BY_TABLE = { user_bookmarks: 'bookmark', user_notes: 'note', user_highlights: 'highlight' } as const;

/** Called on sign-out: the cached offline user id must not survive into the next account. */
export function clearOfflineIdentity(): void { forgetOfflineUser(); }

function isNetworkFailure(error: unknown): boolean {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return true;
  const message = error instanceof Error ? error.message : String((error as { message?: string } | null)?.message ?? '');
  return /failed to fetch|networkerror|network request failed|load failed/i.test(message);
}

/**
 * Offline-first CRUD for bookmarks, notes and highlights.
 * - Writes go to IndexedDB + the sync queue first (user-scoped), then are pushed to the server.
 * - list() merges the server copy with local changes that have not synced yet.
 * - Server rows are only ever read/written for the signed-in user; Supabase RLS still applies
 *   because the sync endpoint uses the user's own token.
 */
export function createCrudService<T extends SupportedRecord>({ path }: { key: string; path: string }) {
  const table = tableFor(path);
  const entity = ENTITY_BY_TABLE[table];

  async function requireUserId(): Promise<string> {
    const id = await getOfflineUserId();
    if (!id) throw new Error('Sign in to access your reading annotations.');
    return id;
  }

  async function persist(item: T, userId: string): Promise<void> {
    const row = toRow(item, table, userId);
    delete row.user_id; delete row.material_id;
    await saveAnnotationLocally({
      userId, entity, data: item as unknown as Record<string, unknown> & { id: string; materialId: string }, payload: row,
    });
    void refreshSyncCounts(userId);
    void flushOfflineChanges(userId);
  }

  return {
    async list(materialId?: string): Promise<T[]> {
      const userId = await requireUserId();
      if (typeof navigator === 'undefined' || navigator.onLine) {
        try {
          let query = supabase.from(table).select('*, material:materials(title)').eq('user_id', userId);
          if (materialId) query = query.eq('material_id', materialId);
          const { data, error } = await query.order('created_at', { ascending: false });
          if (error) throw error;
          const serverItems = (data ?? []).map((row) => fromRow(row as Record<string, any>, table)) as Array<SupportedRecord & Record<string, unknown>>;
          await reconcileServerAnnotations(userId, entity, materialId, serverItems as never).catch(() => undefined);
        } catch (error) {
          if (!isNetworkFailure(error)) {
            const local = await listLocalAnnotations(userId, entity, materialId).catch(() => []);
            if (local.length === 0) throw error;
          }
        }
      }
      return (await listLocalAnnotations(userId, entity, materialId)) as unknown as T[];
    },
    async create(item: T): Promise<T> {
      await persist(item, await requireUserId());
      return item;
    },
    async update(item: T): Promise<T> {
      await persist(item, await requireUserId());
      return item;
    },
    async remove(id: string): Promise<void> {
      const userId = await requireUserId();
      const handled = await removeAnnotationLocally(userId, id);
      if (handled) {
        void refreshSyncCounts(userId);
        void flushOfflineChanges(userId);
        return;
      }
      // No local copy (never listed on this device): delete directly, as before.
      const { error } = await supabase.from(table).delete().eq('id', id).eq('user_id', userId);
      if (error) throw error;
    },
  };
}
