import { useCallback, useEffect, useMemo, useState } from 'react';
import { Trash2, UserPlus } from 'lucide-react';
import { supabase } from '../supabase';
import { useAuth } from '../../group-a/contexts/AuthContext';
import {
  PageHeader, Button, ToastNotification, SearchBar, ConfirmationDialog, TabNavigation, DataTable, EmptyState,
  Pagination, SectionHeader, StatDisplay, StatusBadge, UserAvatar, type DataTableColumn,
} from '../shared';
import { InvitationAdmin } from '../Components/InvitationAdmin';
import { AddMemberModal } from '../Components/AddMemberModal';

type PersonProfile = { id: string; full_name?: string; email?: string } | null;
type MemberRow = { id: string; user_id: string; organisation_id: number; role: 'admin' | 'end_user'; status: 'pending' | 'active' | 'suspended'; joined_at: string; profile?: PersonProfile };
type TabId = 'members' | 'invitations';
type StatusFilter = 'all' | 'active' | 'suspended';

const PAGE_SIZE = 8;
const STATUS_LABEL: Record<MemberRow['status'], string> = { active: 'Active', pending: 'Pending', suspended: 'Suspended' };

/**
 * Organisation members for the signed-in organisation admin, in two tabs:
 * Members (list, suspend / reactivate) and Invitations (generate, share, revoke).
 * Data is read through Supabase as the signed-in admin (row-level security still applies);
 * invitation operations go through the organisation-admin API, which re-checks that the caller
 * administers the organisation.
 */
export default function Members() {
  const { profile } = useAuth();
  const [tab, setTab] = useState<TabId>('members');
  const [adminOrgs, setAdminOrgs] = useState<{ id: number; name: string }[]>([]);
  const [orgId, setOrgId] = useState<number | null>(null);
  const [members, setMembers] = useState<MemberRow[]>([]);
  const [filter, setFilter] = useState<StatusFilter>('all');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [toast, setToast] = useState<{ message: string; variant: 'success' | 'error' | 'info' } | null>(null);
  const [confirmSuspend, setConfirmSuspend] = useState<MemberRow | null>(null);
  const [confirmRemove, setConfirmRemove] = useState<MemberRow | null>(null);
  const [addOpen, setAddOpen] = useState(false);

  const orgName = adminOrgs.find((o) => o.id === orgId)?.name ?? 'your organisation';

  // Which organisations does this person administer?
  useEffect(() => {
    if (!profile?.id) return;
    let cancelled = false;
    void (async () => {
      try {
        const { data: own, error } = await supabase.from('Memberships').select('organisation_id').eq('user_id', profile.id).eq('role', 'admin').eq('status', 'active');
        if (error) throw error;
        const ids = [...new Set((own ?? []).map((x) => Number(x.organisation_id)).filter(Number.isFinite))];
        const { data: orgs } = ids.length ? await supabase.from('Organisation').select('id, "organisation name"').in('id', ids) : { data: [] };
        const named = ids.map((id) => ({ id, name: String((orgs ?? []).find((o) => Number(o.id) === id)?.['organisation name'] ?? `Organisation ${id}`) }));
        if (cancelled) return;
        setAdminOrgs(named);
        setOrgId((current) => (current && ids.includes(current) ? current : ids[0] ?? null));
        if (!ids.length) setLoading(false);
      } catch (error) {
        if (!cancelled) { setToast({ message: error instanceof Error ? error.message : 'Could not load your organisations.', variant: 'error' }); setLoading(false); }
      }
    })();
    return () => { cancelled = true; };
  }, [profile?.id]);

  const loadData = useCallback(async () => {
    if (!orgId) return;
    setLoading(true);
    try {
      const { data: memberData, error: memberError } = await supabase.from('Memberships')
        .select('id, user_id, organisation_id, role, status, joined_at')
        .eq('organisation_id', orgId)
        .order('joined_at', { ascending: false });
      if (memberError) throw memberError;

      const ids = Array.from(new Set((memberData ?? []).map((m) => m.user_id)));
      const { data: profiles } = ids.length
        ? await supabase.from('Profiles').select('id, full_name, email').in('id', ids)
        : { data: [] as NonNullable<PersonProfile>[] };
      const profileOf = (userId: string): PersonProfile => (profiles ?? []).find((p) => p.id === userId) ?? null;

      setMembers((memberData ?? []).map((m) => ({ ...m, profile: profileOf(m.user_id) })) as MemberRow[]);
    } catch (error) {
      setToast({ message: error instanceof Error ? error.message : 'Could not load organisation members.', variant: 'error' });
    } finally { setLoading(false); }
  }, [orgId]);

  useEffect(() => { void loadData(); }, [loadData]);

  const filteredMembers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return members.filter((m) => (filter === 'all' || m.status === filter)
      && (!q || `${m.profile?.full_name ?? ''} ${m.profile?.email ?? ''}`.toLowerCase().includes(q)));
  }, [members, filter, search]);

  const activeCount = members.filter((m) => m.status === 'active').length;
  const suspendedCount = members.filter((m) => m.status === 'suspended').length;
  const adminCount = members.filter((m) => m.role === 'admin' && m.status === 'active').length;
  const pageRows = filteredMembers.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const from = filteredMembers.length ? (page - 1) * PAGE_SIZE + 1 : 0;
  const to = Math.min(page * PAGE_SIZE, filteredMembers.length);

  async function updateMember(id: string, patch: Partial<Pick<MemberRow, 'role' | 'status'>>) {
    // An admin must not suspend or demote their own membership (could leave an organisation without an admin).
    const target = members.find((m) => m.id === id);
    if (target && target.user_id === profile?.id && (patch.status === 'suspended' || patch.role === 'end_user')) {
      setToast({ message: 'You cannot suspend or demote your own administrator membership.', variant: 'error' });
      return;
    }
    setBusyId(id);
    try {
      const { error } = await supabase.from('Memberships').update(patch).eq('id', id).eq('organisation_id', orgId ?? -1);
      if (error) throw error;
      await loadData();
      setToast({ message: 'Membership updated.', variant: 'success' });
    } catch (error) {
      setToast({ message: error instanceof Error ? error.message : 'Membership update failed.', variant: 'error' });
    } finally { setBusyId(null); }
  }

  async function removeMember(member: MemberRow) {
    if (member.user_id === profile?.id || member.role !== 'end_user') {
      setToast({ message: 'Organisation admins can only remove end users from the organisation.', variant: 'error' });
      return;
    }
    setBusyId(member.id);
    try {
      const { data, error } = await supabase.from('Memberships').delete()
        .eq('id', member.id)
        .eq('organisation_id', orgId ?? -1)
        .select('id');
      if (error) throw error;
      if (!data?.length) throw new Error('Member could not be removed. Refresh the page and try again.');
      if (filteredMembers.some((row) => row.id === member.id)) {
        const remainingOnFilter = filteredMembers.length - 1;
        setPage((current) => Math.min(current, Math.max(1, Math.ceil(remainingOnFilter / PAGE_SIZE))));
      }
      await loadData();
      setToast({ message: `${member.profile?.full_name || member.profile?.email || 'Member'} permanently lost access to this organisation.`, variant: 'success' });
    } catch (error) {
      setToast({ message: error instanceof Error ? error.message : 'Could not remove the member.', variant: 'error' });
    } finally { setBusyId(null); }
  }

  const columns: DataTableColumn<MemberRow>[] = [
    { key: 'member', header: 'User', cell: (m) => (
      <span className="flex items-center gap-3">
        <UserAvatar name={m.profile?.full_name || m.profile?.email || 'User'} size="sm" tone="light" />
        <span className="min-w-0">
          <span className="block truncate font-medium text-deep">{m.profile?.full_name || 'Unnamed user'}</span>
          <span className="block truncate text-[13px] text-muted">{m.profile?.email || 'No email available'}</span>
        </span>
      </span>) },
    { key: 'role', header: 'Role', cell: (m) => (m.role === 'admin' ? 'Admin' : 'Member') },
    { key: 'status', header: 'Status', cell: (m) => <StatusBadge dot size="sm" variant={m.status === 'active' ? 'success' : m.status === 'pending' ? 'warning' : 'danger'} label={STATUS_LABEL[m.status]} /> },
    { key: 'joined', header: 'Joined', cell: (m) => (m.joined_at ? new Date(m.joined_at).toLocaleDateString() : '—') },
    { key: 'access', header: 'Access', align: 'right', cell: (m) => (
      <div className="flex justify-end gap-2">
        {m.status === 'active'
          ? <Button variant="outline" size="sm" disabled={busyId === m.id} onClick={() => setConfirmSuspend(m)} aria-label={`Suspend ${m.profile?.full_name || 'member'}`}>Suspend</Button>
          : m.status === 'suspended'
            ? <Button variant="outline" size="sm" disabled={busyId === m.id} onClick={() => void updateMember(m.id, { status: 'active' })} aria-label={`Reactivate ${m.profile?.full_name || 'member'}`}>Reactivate</Button>
            : <span className="self-center text-muted">—</span>}
        {m.role === 'end_user' && m.user_id !== profile?.id && <Button variant="outline" size="sm" disabled={busyId === m.id} onClick={() => setConfirmRemove(m)} leftIcon={<Trash2 size={14} aria-hidden />} aria-label={`Remove ${m.profile?.full_name || 'member'} from this organisation`}>Remove from organisation</Button>}
      </div>
    ) },
  ];

  const tabs = [
    { id: 'members', label: 'Members', count: members.length },
    { id: 'invitations', label: 'Invitations' },
  ];

  return (
    <div className="min-h-screen bg-page pb-20">
      <div className="relative w-full overflow-hidden bg-deep text-white">
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-cover bg-center opacity-35 mix-blend-luminosity"
          style={{ backgroundImage: "url('/images/members-banner-4x.jpeg')" }}
        />
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 bg-deep/35 mix-blend-multiply" />
        <div className="relative z-10 mx-auto max-w-[1312px] px-6 py-8 md:py-10">
          <PageHeader
            title="Members"
            description={`Manage who can access ${orgName}'s library.`}
            breadcrumbs={[{ label: 'Dashboard', to: '/manage' }, { label: 'Members' }]}
            tone="dark"
            className="bg-transparent"
            aside={(
              <div className="min-w-[170px] rounded-md bg-white px-5 py-4 text-deep shadow-sm">
                <p className="text-xs text-muted">Active members</p>
                <p className="mt-1 text-3xl font-semibold">{loading ? '—' : activeCount}</p>
                <p className="mt-1 text-xs text-muted">{members.length} in total</p>
              </div>
            )}
          />
        </div>
      </div>

      <main className="mx-auto max-w-[1312px] space-y-6 px-6 py-8">
        {adminOrgs.length > 1 && (
          <label className="flex items-center gap-3 text-sm text-muted">Managing
            <select className="rounded border border-line bg-white p-2 text-deep" value={orgId ?? ''} onChange={(e) => { setOrgId(Number(e.target.value)); setSearch(''); setPage(1); }}>
              {adminOrgs.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
            </select>
          </label>
        )}

        <TabNavigation aria-label="Member management" tabs={tabs} activeId={tab} onChange={(id) => setTab(id as TabId)} />

        {!orgId && !loading ? (
          <p className="rounded-md border border-line bg-white p-6 text-center text-sm text-muted">Your account has no active organisation-admin membership.</p>
        ) : orgId && (
          <>
            {tab === 'members' && (
              <div className="space-y-8">
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  <div className="rounded-xl border border-line bg-white p-5 shadow-sm"><StatDisplay label="Total members" value={loading ? '—' : members.length} supporting="Everyone with a membership" /></div>
                  <div className="rounded-xl border border-line bg-white p-5 shadow-sm"><StatDisplay label="Active" value={loading ? '—' : activeCount} supporting="Can use the library now" /></div>
                  <div className="rounded-xl border border-line bg-white p-5 shadow-sm"><StatDisplay label="Administrators" value={loading ? '—' : adminCount} supporting="Can manage this organisation" /></div>
                  <div className="rounded-xl border border-line bg-white p-5 shadow-sm"><StatDisplay label="Suspended" value={loading ? '—' : suspendedCount} supporting="Access paused" /></div>
                </div>

                <section aria-labelledby="manage-users" className="space-y-4">
                  <SectionHeader
                    title={<span id="manage-users">Manage users</span>}
                    description="Search your community, pause access temporarily, or remove it permanently."
                    actions={<div className="flex flex-wrap gap-2"><Button size="sm" leftIcon={<UserPlus size={14} aria-hidden />} onClick={() => setAddOpen(true)}>Add member</Button><Button variant="outline" size="sm" onClick={() => setTab('invitations')}>Invite people</Button></div>}
                  />
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <TabNavigation
                      aria-label="Filter members by status"
                      variant="pill"
                      activeId={filter}
                      onChange={(id) => { setFilter(id as StatusFilter); setPage(1); }}
                      tabs={[{ id: 'all', label: 'All members', count: members.length }, { id: 'active', label: 'Active', count: activeCount }, { id: 'suspended', label: 'Suspended', count: suspendedCount }]}
                    />
                    <SearchBar appearance="raised" placeholder="Search by name or email" value={search} onChange={(v) => { setSearch(v); setPage(1); }} className="w-full border border-line sm:w-72" />
                  </div>
                  <div className="rounded-xl border border-line bg-white px-5 pb-4 pt-2 shadow-sm">
                    {loading ? <p className="py-6 text-center text-muted" role="status">Loading memberships…</p> : (
                      <>
                        <DataTable
                          caption="Organisation members"
                          columns={columns}
                          rows={pageRows}
                          getRowKey={(r) => r.id}
                          emptyState={<EmptyState title="No members found" description={search || filter !== 'all' ? 'Try a different name, email or filter.' : 'Invite people from the Invitations tab.'} />}
                        />
                        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-[14px] text-muted">
                          <p>Showing {from}–{to} of {filteredMembers.length} members</p>
                          <Pagination page={page} totalItems={filteredMembers.length} pageSize={PAGE_SIZE} onPageChange={setPage} />
                        </div>
                      </>
                    )}
                  </div>
                </section>
              </div>
            )}

            {tab === 'invitations' && <InvitationAdmin organisationId={orgId} organisationName={orgName} />}
          </>
        )}
      </main>

      {orgId && (
        <AddMemberModal
          open={addOpen}
          organisationId={orgId}
          organisationName={orgName}
          onClose={() => setAddOpen(false)}
          onCreated={(message) => { setAddOpen(false); setToast({ message, variant: 'success' }); void loadData(); }}
        />
      )}

      <ConfirmationDialog
        open={!!confirmSuspend}
        title="Suspend member"
        description={`Suspend ${confirmSuspend?.profile?.full_name || 'this member'}? They will lose access to the library until reactivated.`}
        tone="danger"
        confirmLabel="Suspend"
        onConfirm={() => { const m = confirmSuspend; setConfirmSuspend(null); if (m) void updateMember(m.id, { status: 'suspended' }); }}
        onCancel={() => setConfirmSuspend(null)}
      />
      <ConfirmationDialog
        open={!!confirmRemove}
        title="Remove end user from organisation"
        description={`Remove ${confirmRemove?.profile?.full_name || confirmRemove?.profile?.email || 'this end user'} from ${orgName}? They will immediately lose access to this organisation’s materials. Their LORIS account and access to other organisations will not be affected.`}
        tone="danger"
        confirmLabel="Remove from organisation"
        loading={!!confirmRemove && busyId === confirmRemove.id}
        onConfirm={() => { const m = confirmRemove; if (m) void removeMember(m).then(() => setConfirmRemove(null)); }}
        onCancel={() => setConfirmRemove(null)}
      />
      <ToastNotification open={!!toast} message={toast?.message ?? ''} variant={toast?.variant ?? 'info'} onClose={() => setToast(null)} placement="top-right" />
    </div>
  );
}
