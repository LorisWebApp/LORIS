import { useEffect, useState } from 'react';
import { getAccessToken } from '../integration/loris';
import { toHttps } from '../lib/secureUrl';
import { supabase } from '../services/supabase';

/** Fetches a material through the authenticated API (never a public storage URL). */
export function useProtectedFile(materialId: string | undefined, enabled: boolean) {
  const [blob, setBlob] = useState<Blob | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    if (!enabled || !materialId) return;
    const ctrl = new AbortController();
    setLoading(true); setError(''); setBlob(null);
    (async () => {
      try {
        const token = await getAccessToken();
        if (!token) throw new Error('Sign in to view this material.');
        const { data: material, error: materialError } = await supabase
          .from('materials')
          .select('organisation_id')
          .eq('id', materialId)
          .maybeSingle();
        if (materialError) throw materialError;
        if (!material) throw new Error('This material could not be found.');
        const base = toHttps(((import.meta.env.VITE_API_BASE_URL as string | undefined) ?? '').trim().replace(/\/+$/, ''));
        const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
        if (material.organisation_id != null) headers['X-Organisation-Id'] = String(material.organisation_id);
        const r = await fetch(`${base}/api/materials/${encodeURIComponent(materialId)}/file`, { headers, signal: ctrl.signal });
        if (!r.ok) throw new Error(r.status === 404 ? 'This material is not available.' : 'The material could not be loaded.');
        setBlob(await r.blob());
      } catch (e) { if (!ctrl.signal.aborted) setError(e instanceof Error ? e.message : 'The material could not be loaded.'); }
      finally { if (!ctrl.signal.aborted) setLoading(false); }
    })();
    return () => ctrl.abort();
  }, [materialId, enabled]);
  return { blob, error, loading };
}
