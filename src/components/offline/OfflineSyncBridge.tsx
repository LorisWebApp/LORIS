import { useEffect, useSyncExternalStore } from 'react';
import { CloudOff, RefreshCw } from 'lucide-react';
import { useAuth } from '../../modules/group-a/contexts/AuthContext';
import { supabase } from '../../services/supabase';
import { clearOfflineIdentity } from '../../modules/group-c/services/userCrud';
import {
  flushOfflineChanges,
  getSyncStatus,
  keepMyChangesAndFlush,
  refreshSyncCounts,
  retryFailedAndFlush,
  subscribeSyncStatus,
} from '../../group-d/offline/syncManager';

/**
 * Runs the offline sync for the signed-in user: on sign-in, when the connection returns, when the tab
 * becomes visible again and every minute while online. Renders nothing.
 * Pending changes are NOT deleted on sign-out; they stay tagged with their owner and are only ever
 * sent (or shown) when that same user signs in again.
 */
export function OfflineSyncBridge() {
  const { user } = useAuth();
  const userId = user?.id ?? null;

  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_OUT') { clearOfflineIdentity(); void refreshSyncCounts(null); }
    });
    return () => data.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!userId) return;
    void refreshSyncCounts(userId);
    void flushOfflineChanges(userId);
    const flush = () => void flushOfflineChanges(userId);
    const onVisible = () => { if (document.visibilityState === 'visible') flush(); };
    window.addEventListener('online', flush);
    document.addEventListener('visibilitychange', onVisible);
    const timer = window.setInterval(flush, 60_000);
    return () => {
      window.removeEventListener('online', flush);
      document.removeEventListener('visibilitychange', onVisible);
      window.clearInterval(timer);
    };
  }, [userId]);

  return null;
}

/** Small status line for notes/highlights/bookmarks/progress waiting to sync. Hidden when everything is synced. */
export function SyncStatusBadge({ className = '' }: { className?: string }) {
  const { user } = useAuth();
  const status = useSyncExternalStore(subscribeSyncStatus, getSyncStatus, getSyncStatus);
  if (!user || (!status.syncing && status.pending === 0 && status.failed === 0)) return null;

  const btn = 'rounded-lg border border-line bg-white px-2 py-1 text-xs hover:bg-mint';
  return (
    <div role="status" aria-live="polite" className={`flex flex-wrap items-center gap-2 text-xs text-muted ${className}`}>
      {status.syncing ? <RefreshCw size={14} className="animate-spin" /> : <CloudOff size={14} />}
      {status.syncing && <span>Syncing your changes…</span>}
      {!status.syncing && status.pending > 0 && (
        <span>{status.pending} change{status.pending > 1 ? 's' : ''} saved on this device, waiting to sync</span>
      )}
      {status.failed > 0 && (
        <>
          <span className="text-rose-text">{status.failed} need{status.failed > 1 ? '' : 's'} attention</span>
          <button type="button" className={btn} onClick={() => void retryFailedAndFlush(user.id)}>Retry</button>
          <button type="button" className={btn} onClick={() => void keepMyChangesAndFlush(user.id)}>Keep my version</button>
        </>
      )}
    </div>
  );
}
