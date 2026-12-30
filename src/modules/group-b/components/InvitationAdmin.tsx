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

  async function createInvitation() {
    setBusy(true); setError('');
    try {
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
}
