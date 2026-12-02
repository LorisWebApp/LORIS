import { useCallback, useEffect, useRef, useState } from 'react';

const PROBE_PATH = '/__ping';
const PROBE_INTERVAL_MS = 15000;
/** Generous: slow or high-latency mobile connections must not look offline. */
const PROBE_TIMEOUT_MS = 10000;
/** Consecutive failed probes needed before the app is treated as offline. */
const FAILURES_BEFORE_OFFLINE = 2;

const SUPABASE_URL = ((import.meta.env.VITE_SUPABASE_URL as string | undefined) ?? '').replace(/\/+$/, '');

async function reachable(url: string, init: RequestInit): Promise<void> {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS);
  try {
    await fetch(url, { ...init, cache: 'no-store', signal: controller.signal });
  } finally {
    window.clearTimeout(timeout);
  }
}

/**
 * Real connectivity, not just the browser flag. `navigator.onLine` stays true on a connection that is up
 * but has no internet (hotel Wi-Fi, a dead VPN), so we also probe the network. The app counts as online if
 * EITHER our own host OR the Supabase host answers, and it is only treated as offline after two failed probes
 * in a row, so one slow or dropped request no longer shows the "No internet connection" prompt.
 */
export function useConnectivity(): { online: boolean; recheck: () => void } {
  const [online, setOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine));
  const mounted = useRef(true);
  const failures = useRef(0);

  const probe = useCallback(async () => {
    if (!navigator.onLine) {
      failures.current = FAILURES_BEFORE_OFFLINE;
      if (mounted.current) setOnline(false);
      return;
    }

    const attempts: Promise<void>[] = [reachable(`${PROBE_PATH}?t=${Date.now()}`, { method: 'GET' })];
    // no-cors: an opaque response still proves the host was reached, and needs no CORS configuration.
    if (SUPABASE_URL) attempts.push(reachable(`${SUPABASE_URL}/auth/v1/health`, { method: 'GET', mode: 'no-cors' }));

    try {
      await Promise.any(attempts);
      failures.current = 0;
      if (mounted.current) setOnline(true);
    } catch {
      failures.current += 1;
      if (mounted.current && failures.current >= FAILURES_BEFORE_OFFLINE) setOnline(false);
    }
  }, []);

  useEffect(() => {
    mounted.current = true;
    void probe();

    const onOnline = () => void probe();
    const onOffline = () => {
      failures.current = FAILURES_BEFORE_OFFLINE;
      setOnline(false);
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible') void probe();
    };

    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    window.addEventListener('focus', onOnline);
    document.addEventListener('visibilitychange', onVisible);
    const interval = window.setInterval(() => void probe(), PROBE_INTERVAL_MS);

    return () => {
      mounted.current = false;
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('focus', onOnline);
      document.removeEventListener('visibilitychange', onVisible);
      window.clearInterval(interval);
    };
  }, [probe]);

  return { online, recheck: () => void probe() };
}
