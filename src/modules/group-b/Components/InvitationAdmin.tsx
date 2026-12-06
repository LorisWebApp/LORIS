import { useEffect, useState } from 'react';
import { getUploadApiBaseUrl, getUploadAuthContext } from '../services/uploadAuth';

type Role = 'admin' | 'end_user';
type Invitation = { id: string; code: string; role: Role; createdAt: string; expiresAt: string; maxUses: number; usesCount: number; status: 'active' | 'expired' | 'exhausted' | 'revoked' };
type Person = { id: string; fullName: string; email: string };

async function api<T>(orgId: number, path: string, init: RequestInit = {}): Promise<T> {
  const auth = await getUploadAuthContext(orgId);
  const base = getUploadApiBaseUrl().replace(/\/+$/, '');
  const response = await fetch(`${base}/api${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${auth.accessToken}`,
      'X-Organisation-Id': String(orgId),
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      ...init.headers,
    },
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(typeof body.error === 'string' ? body.error : 'The request failed.');
  return body as T;
}

export function InvitationAdmin({ organisationIds, onMemberAdded }: { organisationIds: number[]; onMemberAdded: () => void }) {
  const [orgId, setOrgId] = useState<number>(organisationIds[0] ?? 0);
  const [items, setItems] = useState<Invitation[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [role, setRole] = useState<Role>('end_user');
  const [maxUses, setMaxUses] = useState('10');
  const [durationDays, setDurationDays] = useState('30');
  const [createOpen, setCreateOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState('');
  const [people, setPeople] = useState<Person[]>([]);
  const [memberRole, setMemberRole] = useState<Role>('end_user');
  const [shareItem, setShareItem] = useState<Invitation | null>(null);

  async function loadInvitations() {
    if (!orgId) return;
    setLoading(true); setError('');
    try { const data = await api<{ items: Invitation[] }>(orgId, '/organisation/invitation-codes'); setItems(data.items); }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not load invitations.'); }
    finally { setLoading(false); }
  }
  useEffect(() => { setOrgId(organisationIds[0] ?? 0); }, [organisationIds.join(',')]);
  useEffect(() => { void loadInvitations(); }, [orgId]);

  async function createInvitation() {
    setBusy(true); setError('');
    try {
      const expiresAt = new Date(Date.now() + Number(durationDays) * 86_400_000).toISOString();
      await api(orgId, '/organisation/invitation-codes', { method: 'POST', body: JSON.stringify({ role, expiresAt, maxUses: Number(maxUses) }) });
      setCreateOpen(false);
      await loadInvitations();
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not create invitation.'); }
    finally { setBusy(false); }
  }
  async function searchPeople() {
    setError('');
    try { const data = await api<{ items: Person[] }>(orgId, `/organisation/users/search?q=${encodeURIComponent(search.trim())}`); setPeople(data.items); }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not search users.'); }
  }
  async function addPerson(person: Person) {
    setBusy(true); setError('');
    try { await api(orgId, '/organisation/members', { method: 'POST', body: JSON.stringify({ userId: person.id, role: memberRole }) }); setPeople((p) => p.filter((item) => item.id !== person.id)); onMemberAdded(); }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not add user.'); }
    finally { setBusy(false); }
  }
  async function revoke(item: Invitation) {
    setBusy(true); setError('');
    try { await api(orgId, `/organisation/invitation-codes/${encodeURIComponent(item.id)}/revoke`, { method: 'POST' }); await loadInvitations(); }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not revoke invitation.'); }
    finally { setBusy(false); }
  }
  function invitationLink(item: Invitation) {
    return `${window.location.origin}/register?code=${encodeURIComponent(item.code)}`;
  }
  async function shareInstagram(item: Invitation) {
    const link = invitationLink(item);
    // Open synchronously in the click handler so the browser does not block the new tab.
    window.open('https://www.instagram.com/', '_blank', 'noopener,noreferrer');
    try {
      await navigator.clipboard.writeText(link);
    } catch {
      setError(`Instagram opened. Copy this invitation link to share it: ${link}`);
    }
  }

  return <div className="space-y-8">
    {error && <p role="alert" className="rounded border border-rose-300 bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}
    <div className="grid gap-5 lg:grid-cols-2">
      <section className="flex items-center justify-between gap-4 rounded-lg border border-line bg-white p-5 shadow-sm">
        <div><h2 className="font-serif text-xl text-deep">Member Invitation</h2><p className="mt-1 text-sm text-muted">Invite people to explore your organisation’s library.</p></div>
        <button className="shrink-0 rounded bg-deep px-4 py-3 text-sm font-semibold text-white" onClick={() => setCreateOpen(true)}>Generate Invitation</button>
      </section>
      <section className="rounded-lg border border-line bg-white p-5 shadow-sm">
        <h2 className="font-serif text-xl text-deep">Add Members Manually</h2><p className="mt-1 text-sm text-muted">Add an existing LORIS account by email.</p>
        <div className="mt-4 flex gap-2"><input className="min-w-0 flex-1 rounded border border-line px-3 py-2" type="email" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search accounts"/><button className="rounded bg-deep px-4 text-sm font-semibold text-white disabled:opacity-50" disabled={busy || search.trim().length < 3} onClick={() => void searchPeople()}>Search</button></div>
        {people.map((person) => <div key={person.id} className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded border border-line p-3"><span className="text-sm"><strong>{person.fullName || person.email}</strong><span className="ml-2 text-muted">{person.email}</span></span><div className="flex items-center gap-2"><select aria-label={`Role for ${person.email}`} className="rounded border border-line p-2 text-sm" value={memberRole} onChange={(e) => setMemberRole(e.target.value as Role)}><option value="end_user">End user</option><option value="admin">Organisation admin</option></select><button className="rounded bg-deep px-3 py-2 text-sm text-white disabled:opacity-50" disabled={busy} onClick={() => void addPerson(person)}>Add</button></div></div>)}
        {people.length === 0 && search && <p className="mt-2 text-xs text-muted">Search results appear here.</p>}
      </section>
    </div>
    {organisationIds.length > 1 && <label className="text-sm text-muted">Managing organisation <select className="ml-2 rounded border border-line bg-white p-2 text-deep" value={orgId} onChange={(e) => setOrgId(Number(e.target.value))}>{organisationIds.map((id) => <option key={id} value={id}>Organisation {id}</option>)}</select></label>}
    <section className="overflow-hidden rounded-lg border border-line bg-white shadow-sm">
      <div className="px-5 py-4"><h2 className="font-serif text-2xl text-deep">Member invitations</h2></div>
      <div className="overflow-x-auto"><table className="w-full min-w-[850px] text-left text-sm"><thead className="bg-deep text-white"><tr><th className="p-3">Invitation token</th><th>Role</th><th>Status</th><th>Created</th><th>Expiring</th><th>Used / Max</th><th>Access</th><th>Share</th></tr></thead><tbody>
        {loading && <tr><td colSpan={8} className="p-5 text-center text-muted">Loading invitations…</td></tr>}
        {!loading && items.map((item) => <tr key={item.id} className="border-t border-line"><td className="p-3 font-mono">{item.code}</td><td>{item.role === 'admin' ? 'Organisation admin' : 'End user'}</td><td className="capitalize">{item.status}</td><td>{new Date(item.createdAt).toLocaleDateString()}</td><td>{new Date(item.expiresAt).toLocaleDateString()}</td><td>{item.usesCount} / {item.maxUses}</td><td>{item.status === 'active' ? <button className="rounded border border-rose-300 px-3 py-1 text-rose-700 disabled:opacity-50" disabled={busy} onClick={() => void revoke(item)}>Revoke</button> : item.status === 'exhausted' ? 'Max used' : item.status}</td><td>{item.status === 'active' ? <button className="rounded border border-line px-3 py-1" onClick={() => setShareItem(item)}>Share</button> : '—'}</td></tr>)}
        {!loading && !items.length && <tr><td colSpan={8} className="p-8 text-center text-muted">No invitations yet.</td></tr>}
      </tbody></table></div>
    </section>
    {shareItem && <div className="fixed inset-0 z-[60] grid place-items-center bg-black/50 p-4" onMouseDown={(e) => { if (e.target === e.currentTarget) setShareItem(null); }}><section role="dialog" aria-modal="true" aria-labelledby="share-invitation-title" className="w-full max-w-sm space-y-3 rounded-xl bg-white p-6 shadow-xl"><div className="flex items-center justify-between"><h2 id="share-invitation-title" className="font-serif text-2xl text-deep">Share invitation</h2><button aria-label="Close share dialog" className="rounded px-2 py-1 text-muted hover:bg-mint-soft" onClick={() => setShareItem(null)}>×</button></div><p className="text-sm text-muted">Share this invitation link with someone who should join your organisation.</p><a className="block rounded-lg border border-line px-4 py-3 hover:bg-mint-soft" target="_blank" rel="noreferrer" href={'https://wa.me/?text=' + encodeURIComponent('Join our organisation on LORIS: ' + invitationLink(shareItem))}>WhatsApp</a><a className="block rounded-lg border border-line px-4 py-3 hover:bg-mint-soft" target="_blank" rel="noreferrer" href={'https://www.facebook.com/sharer/sharer.php?u=' + encodeURIComponent(invitationLink(shareItem))}>Facebook</a><a className="block rounded-lg border border-line px-4 py-3 hover:bg-mint-soft" href={'mailto:?subject=' + encodeURIComponent('Join our organisation on LORIS') + '&body=' + encodeURIComponent('Use this invitation link: ' + invitationLink(shareItem))}>Email</a><button className="w-full rounded-lg border border-line px-4 py-3 text-left hover:bg-mint-soft" onClick={() => void shareInstagram(shareItem)}>Instagram <span className="text-sm text-muted">(copy link and open Instagram)</span></button><button className="w-full rounded-lg bg-deep px-4 py-3 font-semibold text-white" onClick={async () => { try { await navigator.clipboard.writeText(invitationLink(shareItem)); setShareItem(null); } catch { setError('Could not copy the invitation link. Allow clipboard access and try again.'); } }}>Copy invitation link</button></section></div>}    {createOpen && <div className="fixed inset-0 z-50 grid place-items-center bg-black/50 p-4" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) setCreateOpen(false); }}><section role="dialog" aria-modal="true" aria-labelledby="create-invitation-title" className="w-full max-w-md space-y-5 rounded-xl bg-white p-8 shadow-xl">
      <h2 id="create-invitation-title" className="font-serif text-2xl text-deep">Generate Invitation</h2>
      <label className="block text-sm font-medium text-deep">Role<select className="mt-2 block w-full rounded border border-line p-3" value={role} onChange={(e) => setRole(e.target.value as Role)}><option value="end_user">End user</option><option value="admin">Organisation admin</option></select></label>
      <label className="block text-sm font-medium text-deep">Max Uses<input className="mt-2 block w-full rounded border border-line p-3" type="number" min="1" step="1" value={maxUses} onChange={(e) => setMaxUses(e.target.value)} /></label>
      <label className="block text-sm font-medium text-deep">Duration (days)<input className="mt-2 block w-full rounded border border-line p-3" type="number" min="1" step="1" value={durationDays} onChange={(e) => setDurationDays(e.target.value)} /></label>
      <button className="w-full rounded bg-deep px-4 py-3 font-semibold text-white disabled:opacity-50" disabled={busy || !orgId || Number(maxUses) < 1 || Number(durationDays) < 1} onClick={() => void createInvitation()}>{busy ? 'Generating…' : 'Generate Invitation'}</button>
    </section></div>}
  </div>;
}
