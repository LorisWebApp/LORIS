<<<<<<< Updated upstream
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
=======
import { useCallback, useEffect, useState } from 'react';
import { Copy, Info, Link2, Plus, Share2, Ban } from 'lucide-react';
import { Button, ConfirmationDialog, Modal, SearchBar, TabNavigation } from '../shared';
import {
  SHARE_TARGETS, copyText, formatDate, invitationLink, orgApi, roleLabel, shareMessage,
  type Invitation, type InvitationFilter, type InvitationList, type OrgRole,
} from './invitationApi';

const STATUS_STYLE: Record<Invitation['status'], string> = {
  active: 'bg-emerald-50 text-emerald-700',
  expired: 'bg-amber-50 text-amber-700',
  exhausted: 'bg-slate-100 text-slate-600',
  revoked: 'bg-rose-50 text-rose-700',
};
const EMPTY_COUNTS: InvitationList['counts'] = { all: 0, active: 0, expired: 0, exhausted: 0, revoked: 0 };
const DURATIONS = [{ label: '1 day', days: 1 }, { label: '7 days', days: 7 }, { label: '30 days', days: 30 }, { label: '90 days', days: 90 }];

/** Generate, share, review and revoke invitations for ONE organisation (the server re-checks admin rights). */
export function InvitationAdmin({ organisationId, organisationName }: { organisationId: number; organisationName: string }) {
  const [items, setItems] = useState<Invitation[]>([]);
  const [counts, setCounts] = useState(EMPTY_COUNTS);
  const [filter, setFilter] = useState<InvitationFilter>('all');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [createOpen, setCreateOpen] = useState(false);
  const [role, setRole] = useState<OrgRole>('end_user');
  const [maxUses, setMaxUses] = useState('10');
  const [days, setDays] = useState('30');

  const [shareItem, setShareItem] = useState<Invitation | null>(null);
  const [usageItem, setUsageItem] = useState<Invitation | null>(null);
  const [revokeItem, setRevokeItem] = useState<Invitation | null>(null);

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const query = new URLSearchParams({ status: filter });
      if (search.trim()) query.set('search', search.trim());
      const data = await orgApi<InvitationList>(organisationId, `/organisation/invitation-codes?${query}`);
      setItems(data.items); setCounts(data.counts ?? EMPTY_COUNTS);
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not load invitations.'); }
    finally { setLoading(false); }
  }, [organisationId, filter, search]);

  useEffect(() => { const t = setTimeout(() => void load(), search ? 300 : 0); return () => clearTimeout(t); }, [load, search]);
  useEffect(() => { setFilter('all'); setSearch(''); }, [organisationId]);
>>>>>>> Stashed changes

  async function createInvitation() {
    setBusy(true); setError('');
    try {
<<<<<<< Updated upstream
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
=======
      const expiresAt = new Date(Date.now() + Number(days) * 86_400_000).toISOString();
      const created = await orgApi<Invitation>(organisationId, '/organisation/invitation-codes', { method: 'POST', body: JSON.stringify({ role, expiresAt, maxUses: Number(maxUses) }) });
      setCreateOpen(false);
      await load();
      setShareItem(created); // offer sharing straight away
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not create the invitation.'); }
    finally { setBusy(false); }
  }

  async function revoke(item: Invitation) {
    setBusy(true); setError('');
    try {
      await orgApi(organisationId, `/organisation/invitation-codes/${encodeURIComponent(item.id)}/revoke`, { method: 'POST' });
      setRevokeItem(null); setNotice('Invitation revoked. It can no longer be used.');
      await load();
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not revoke the invitation.'); }
    finally { setBusy(false); }
  }

  async function copy(value: string, label: string) {
    setNotice((await copyText(value)) ? `${label} copied.` : `Could not copy the ${label.toLowerCase()}. Allow clipboard access and try again.`);
  }

  const tabs = (['all', 'active', 'expired', 'exhausted', 'revoked'] as const).map((id) => ({ id, label: id[0].toUpperCase() + id.slice(1), count: counts[id] }));
  const valid = Number(maxUses) >= 1 && Number.isInteger(Number(maxUses)) && Number(days) >= 1 && Number.isInteger(Number(days));

  return (
    <section className="space-y-5" aria-label="Invitations">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="font-serif text-2xl text-deep">Invitations</h2>
          <p className="mt-1 max-w-xl text-sm text-muted">Create a link or code for {organisationName}. People who use it register or log in, then join with the role you choose.</p>
        </div>
        <Button leftIcon={<Plus size={16} />} onClick={() => { setError(''); setCreateOpen(true); }}>Generate invitation</Button>
      </div>

      {error && <p role="alert" className="rounded border border-rose-300 bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}
      {notice && <p role="status" className="rounded border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <TabNavigation aria-label="Filter invitations" variant="pill" tabs={tabs} activeId={filter} onChange={(id) => setFilter(id as InvitationFilter)} />
        <div className="w-full sm:w-64"><SearchBar placeholder="Search by code…" value={search} onChange={setSearch} className="text-xs" /></div>
      </div>

      <div className="overflow-hidden rounded-lg border border-line bg-white shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[860px] border-collapse text-left text-sm">
            <caption className="sr-only">Invitations for {organisationName}</caption>
            <thead className="bg-deep text-[11px] uppercase tracking-[0.12em] text-white">
              <tr>{['Invitation', 'Role', 'Status', 'Created', 'Expires', 'Used', 'Actions'].map((h) => <th key={h} className={`px-3 py-2.5 font-semibold ${h === 'Actions' ? 'text-right' : ''}`}>{h}</th>)}</tr>
            </thead>
            <tbody>
              {loading && <tr><td colSpan={7} className="p-6 text-center text-muted">Loading invitations…</td></tr>}
              {!loading && items.map((item) => (
                <tr key={item.id} className="border-t border-line align-middle">
                  <td className="px-3 py-3">
                    <p className="font-mono text-[13px] font-semibold text-deep">{item.code}</p>
                    <p className="mt-0.5 max-w-[240px] truncate text-[11px] text-muted">{invitationLink(item.code)}</p>
                  </td>
                  <td className="px-3 py-3">{roleLabel(item.role)}</td>
                  <td className="px-3 py-3"><span className={`inline-flex rounded-full px-2 py-1 text-[10px] font-semibold uppercase tracking-wide ${STATUS_STYLE[item.status]}`}>{item.status}</span></td>
                  <td className="whitespace-nowrap px-3 py-3 text-muted">{formatDate(item.createdAt)}</td>
                  <td className="whitespace-nowrap px-3 py-3 text-muted">{formatDate(item.expiresAt)}</td>
                  <td className="whitespace-nowrap px-3 py-3 tabular-nums">{item.usesCount} / {item.maxUses ?? '∞'}</td>
                  <td className="px-3 py-3">
                    <div className="flex flex-wrap justify-end gap-1.5">
                      <Button size="sm" variant="outline" leftIcon={<Link2 size={14} />} onClick={() => void copy(invitationLink(item.code), 'Invitation link')}>Copy link</Button>
                      {item.status === 'active' && <Button size="sm" variant="outline" leftIcon={<Share2 size={14} />} onClick={() => setShareItem(item)}>Share</Button>}
                      <Button size="sm" variant="outline" leftIcon={<Info size={14} />} onClick={() => setUsageItem(item)}>Usage</Button>
                      {item.status === 'active' && <Button size="sm" variant="danger" leftIcon={<Ban size={14} />} onClick={() => setRevokeItem(item)}>Revoke</Button>}
                    </div>
                  </td>
                </tr>
              ))}
              {!loading && !items.length && <tr><td colSpan={7} className="p-8 text-center text-muted">{counts.all ? 'No invitations match this filter.' : 'No invitations yet. Generate one to start inviting people.'}</td></tr>}
            </tbody>
          </table>
        </div>
      </div>

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} dismissible={!busy} title="Generate invitation" description={`People who accept will join ${organisationName}.`}
        actions={<><Button variant="text" onClick={() => setCreateOpen(false)} disabled={busy}>Cancel</Button><Button loading={busy} disabled={!valid} onClick={() => void createInvitation()}>Generate</Button></>}>
        <div className="space-y-4">
          <label className="block text-sm font-medium text-deep">Role they receive
            <select className="mt-2 block w-full rounded border border-line bg-white p-3" value={role} onChange={(e) => setRole(e.target.value as OrgRole)}>
              <option value="end_user">Member</option><option value="admin">Organisation admin</option>
            </select>
          </label>
          <label className="block text-sm font-medium text-deep">Maximum number of people
            <input className="mt-2 block w-full rounded border border-line p-3" type="number" min={1} step={1} value={maxUses} onChange={(e) => setMaxUses(e.target.value)} />
          </label>
          <div>
            <label className="block text-sm font-medium text-deep">Valid for (days)
              <input className="mt-2 block w-full rounded border border-line p-3" type="number" min={1} step={1} value={days} onChange={(e) => setDays(e.target.value)} />
            </label>
            <div className="mt-2 flex flex-wrap gap-2">{DURATIONS.map((d) => <button key={d.days} type="button" onClick={() => setDays(String(d.days))} className={`rounded-full px-3 py-1 text-xs ${Number(days) === d.days ? 'bg-deep text-white' : 'bg-mint text-ink hover:bg-line'}`}>{d.label}</button>)}</div>
          </div>
        </div>
      </Modal>

      <ShareDialog item={shareItem} organisationName={organisationName} onClose={() => setShareItem(null)} onCopied={setNotice} />

      <Modal open={!!usageItem} onClose={() => setUsageItem(null)} title="Invitation usage" size="sm" actions={<Button variant="text" onClick={() => setUsageItem(null)}>Close</Button>}>
        {usageItem && (
          <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
            <dt className="text-muted">Code</dt><dd className="font-mono">{usageItem.code}</dd>
            <dt className="text-muted">Status</dt><dd className="capitalize">{usageItem.status}</dd>
            <dt className="text-muted">Role</dt><dd>{roleLabel(usageItem.role)}</dd>
            <dt className="text-muted">Used</dt><dd>{usageItem.usesCount} of {usageItem.maxUses ?? 'unlimited'}</dd>
            <dt className="text-muted">Remaining</dt><dd>{usageItem.maxUses == null ? 'Unlimited' : Math.max(0, usageItem.maxUses - usageItem.usesCount)}</dd>
            <dt className="text-muted">Created</dt><dd>{formatDate(usageItem.createdAt)}</dd>
            <dt className="text-muted">Expires</dt><dd>{formatDate(usageItem.expiresAt)}</dd>
            {usageItem.revokedAt && <><dt className="text-muted">Revoked</dt><dd>{formatDate(usageItem.revokedAt)}</dd></>}
          </dl>
        )}
      </Modal>

      <ConfirmationDialog open={!!revokeItem} title="Revoke invitation" tone="danger" confirmLabel="Revoke" loading={busy}
        description={<>Revoke <span className="font-mono">{revokeItem?.code}</span>? Nobody will be able to join with it any more. People who already joined keep their membership.</>}
        onConfirm={() => revokeItem && void revoke(revokeItem)} onCancel={() => setRevokeItem(null)} />
    </section>
  );
}

function ShareDialog({ item, organisationName, onClose, onCopied }: { item: Invitation | null; organisationName: string; onClose: () => void; onCopied: (message: string) => void }) {
  const link = item ? invitationLink(item.code) : '';
  const message = shareMessage(organisationName, link);
  const subject = `Join ${organisationName} on LORIS`;
  const canNativeShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  async function nativeShare() {
    try { await navigator.share({ title: subject, text: message.split('\n\n')[0], url: link }); onClose(); }
    catch { /* dismissed by the person */ }
  }
  async function viaInstagram() {
    // Opened synchronously so the browser does not block the tab; Instagram has no web share link.
    window.open('https://www.instagram.com/', '_blank', 'noopener,noreferrer');
    onCopied((await copyText(message)) ? 'Message copied. Paste it in Instagram to share the invitation.' : `Instagram opened. Copy this link to share it: ${link}`);
    onClose();
  }

  return (
    <Modal open={!!item} onClose={onClose} title="Share invitation" size="sm" description={`Invite people to ${organisationName}.`} actions={<Button variant="text" onClick={onClose}>Done</Button>}>
      {item && (
        <div className="space-y-2">
          <div className="rounded-lg bg-mint-soft p-3 text-xs"><p className="font-mono font-semibold text-deep">{item.code}</p><p className="mt-1 break-all text-muted">{link}</p></div>
          {canNativeShare && <Button fullWidth leftIcon={<Share2 size={16} />} onClick={() => void nativeShare()}>Share using your device</Button>}
          {SHARE_TARGETS.map((t) => t.href
            ? <a key={t.id} href={t.href(message, link, subject)} target={t.id === 'email' || t.id === 'sms' ? undefined : '_blank'} rel="noreferrer noopener" className="block rounded-lg border border-line px-4 py-3 text-deep hover:bg-mint-soft">{t.label}</a>
            : <button key={t.id} type="button" onClick={() => void viaInstagram()} className="block w-full rounded-lg border border-line px-4 py-3 text-left text-deep hover:bg-mint-soft">{t.label} <span className="text-xs text-muted">({t.note})</span></button>)}
          <div className="grid grid-cols-2 gap-2 pt-1">
            <Button variant="outline" leftIcon={<Link2 size={15} />} onClick={async () => { onCopied((await copyText(link)) ? 'Invitation link copied.' : 'Could not copy the link.'); onClose(); }}>Copy link</Button>
            <Button variant="outline" leftIcon={<Copy size={15} />} onClick={async () => { onCopied((await copyText(item.code)) ? 'Invitation code copied.' : 'Could not copy the code.'); onClose(); }}>Copy code</Button>
          </div>
        </div>
      )}
    </Modal>
  );
>>>>>>> Stashed changes
}
