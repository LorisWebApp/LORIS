import { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, Shield, UserPlus, X } from 'lucide-react';
import { supabase } from '../supabase';
import { useAuth } from '../../group-a/contexts/AuthContext';
import { PageHeader, Button, StatusBadge, ToastNotification, DataTable, SearchBar, ConfirmationDialog } from '../shared';

type PersonProfile = { full_name?: string; email?: string } | null;
type MemberRow = { id: string; user_id: string; organisation_id: number; role: 'admin' | 'end_user'; status: 'pending' | 'active' | 'suspended'; joined_at: string; profile?: PersonProfile };
type RequestRow = { id: string; user_id: string; organisation_id: number; profile?: PersonProfile };

/**
 * Organisation members for the signed-in organisation admin: pending join requests (approve / deny),
 * the member list with search, and role / status management. Everything is read and written through
 * Supabase as the signed-in admin, so row-level security still decides what is allowed.
 * (Invitation codes are intentionally not part of this page.)
 */
export default function Members() {
  const { profile } = useAuth();
  const [members, setMembers] = useState<MemberRow[]>([]);
  const [requests, setRequests] = useState<RequestRow[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [toast, setToast] = useState<{ message: string; variant: 'success' | 'error' | 'info' } | null>(null);
  const [adminOrganisationIds, setAdminOrganisationIds] = useState<number[]>([]);
  const [confirmSuspend, setConfirmSuspend] = useState<MemberRow | null>(null);

  const loadData = useCallback(async () => {
    if (!profile?.id) return;
    setLoading(true);
    try {
      const { data: own, error: ownError } = await supabase.from('Memberships').select('organisation_id').eq('user_id', profile.id).eq('role', 'admin').eq('status', 'active');
      if (ownError) throw ownError;
      const ids = (own ?? []).map((x) => Number(x.organisation_id)).filter(Number.isFinite);
      setAdminOrganisationIds(ids);
      if (!ids.length) { setMembers([]); setRequests([]); return; }

      const { data: memberData, error: memberError } = await supabase.from('Memberships')
        .select('id, user_id, organisation_id, role, status, joined_at')
        .in('organisation_id', ids)
        .order('joined_at', { ascending: false });
      if (memberError) throw memberError;

      // Join requests are optional: if the table is not available the page still works.
      const { data: requestData, error: requestError } = await supabase.from('JoinRequests')
        .select('id, user_id, organisation_id')
        .in('organisation_id', ids)
        .eq('status', 'pending');
      if (requestError) console.warn('Join requests unavailable:', requestError.message);

      const userIds = Array.from(new Set([...(memberData ?? []).map((m) => m.user_id), ...(requestData ?? []).map((r) => r.user_id)]));
      const { data: profiles } = userIds.length
        ? await supabase.from('Profiles').select('id, full_name, email').in('id', userIds)
        : { data: [] as { id: string; full_name?: string; email?: string }[] };
      const profileOf = (id: string): PersonProfile => profiles?.find((p) => p.id === id) ?? null;

      setMembers((memberData ?? []).map((m) => ({ ...m, profile: profileOf(m.user_id) })) as MemberRow[]);
      setRequests(requestError ? [] : ((requestData ?? []).map((r) => ({ ...r, profile: profileOf(r.user_id) })) as RequestRow[]));
    } catch (error) {
      setToast({ message: error instanceof Error ? error.message : 'Could not load organisation members.', variant: 'error' });
    } finally { setLoading(false); }
  }, [profile?.id]);

  useEffect(() => { void loadData(); }, [loadData]);

  const filteredMembers = useMemo(
    () => members.filter((m) => `${m.profile?.full_name ?? ''} ${m.profile?.email ?? ''}`.toLowerCase().includes(search.trim().toLowerCase())),
    [members, search],
  );

  async function approveRequest(request: RequestRow) {
    setBusyId(request.id);
    try {
      // The membership is created for the organisation the request was made to.
      const { error: insertError } = await supabase.from('Memberships').insert({ user_id: request.user_id, organisation_id: request.organisation_id, role: 'end_user', status: 'active' });
      if (insertError) throw insertError;
      const { error: deleteError } = await supabase.from('JoinRequests').delete().eq('id', request.id);
      if (deleteError) throw deleteError;
      setToast({ message: 'Member approved.', variant: 'success' });
      await loadData();
    } catch (error) {
      setToast({ message: error instanceof Error ? error.message : 'Failed to approve the request.', variant: 'error' });
    } finally { setBusyId(null); }
  }

  async function denyRequest(request: RequestRow) {
    setBusyId(request.id);
    try {
      const { error } = await supabase.from('JoinRequests').delete().eq('id', request.id);
      if (error) throw error;
      setToast({ message: 'Request denied.', variant: 'info' });
      await loadData();
    } catch (error) {
      setToast({ message: error instanceof Error ? error.message : 'Failed to deny the request.', variant: 'error' });
    } finally { setBusyId(null); }
  }

  async function updateMember(id: string, patch: Partial<Pick<MemberRow, 'role' | 'status'>>) {
    // An admin must not suspend or demote their own membership (could leave an organisation without an admin).
    const target = members.find((m) => m.id === id);
    if (target && target.user_id === profile?.id && (patch.status === 'suspended' || patch.role === 'end_user')) {
      setToast({ message: 'You cannot suspend or demote your own administrator membership.', variant: 'error' });
      return;
    }
    setBusyId(id);
    try {
      const { error } = await supabase.from('Memberships').update(patch).eq('id', id);
      if (error) throw error;
      await loadData();
      setToast({ message: 'Membership updated.', variant: 'success' });
    } catch (error) {
      setToast({ message: error instanceof Error ? error.message : 'Membership update failed.', variant: 'error' });
    } finally { setBusyId(null); }
  }

  const memberColumns = [
    {
      key: 'member', header: 'Member',
      cell: (row: MemberRow) => (
        <div className="flex items-center gap-4">
          <div className="h-10 w-10 shrink-0 rounded-full bg-ink text-white flex items-center justify-center font-bold text-sm">
            {row.profile?.full_name ? row.profile.full_name.charAt(0).toUpperCase() : 'U'}
          </div>
          <div>
            <p className="font-semibold text-deep">{row.profile?.full_name || 'Unnamed user'}</p>
            <p className="text-[14px] text-muted">{row.profile?.email || 'No email available'}</p>
          </div>
        </div>
      ),
    },
    {
      key: 'role', header: 'Role',
      cell: (row: MemberRow) => (
        <div className="flex items-center gap-2 text-deep font-medium capitalize">
          {row.role === 'admin' ? <Shield size={16} className="text-brand" /> : <UserPlus size={16} className="text-muted" />}
          <span>{row.role === 'end_user' ? 'member' : row.role}</span>
        </div>
      ),
    },
    {
      key: 'status', header: 'Status',
      cell: (row: MemberRow) => <StatusBadge label={row.status.toUpperCase()} variant={row.status === 'active' ? 'success' : row.status === 'pending' ? 'warning' : 'danger'} dot />,
    },
    {
      key: 'joined', header: 'Joined',
      cell: (row: MemberRow) => <span className="text-[14px] text-muted">{row.joined_at ? new Date(row.joined_at).toLocaleDateString() : '—'}</span>,
    },
    {
      key: 'actions', header: 'Actions', align: 'right' as const,
      cell: (row: MemberRow) => (
        <div className="flex flex-wrap justify-end gap-2">
          {row.status === 'pending' && <Button size="sm" disabled={busyId === row.id} onClick={() => void updateMember(row.id, { status: 'active' })}>Approve</Button>}
          {row.status === 'active' && <Button size="sm" variant="outline" disabled={busyId === row.id} onClick={() => setConfirmSuspend(row)}>Suspend</Button>}
          {row.status === 'suspended' && <Button size="sm" variant="outline" disabled={busyId === row.id} onClick={() => void updateMember(row.id, { status: 'active' })}>Reactivate</Button>}
          {row.role === 'end_user' && row.status === 'active' && <Button size="sm" variant="text" disabled={busyId === row.id} onClick={() => void updateMember(row.id, { role: 'admin' })}>Make admin</Button>}
        </div>
      ),
    },
  ];

  return (
    <div className="min-h-screen bg-page pb-20">
      <div className="border-b border-line bg-white">
        <div className="mx-auto max-w-[1312px] px-6 py-8">
          <PageHeader title="Members" description="Manage your community and access to the library." breadcrumbs={[{ label: 'Dashboard', to: '/manage' }, { label: 'Members' }]} />
        </div>
      </div>

      <main className="mx-auto max-w-[1312px] space-y-8 px-6 py-8">
        {requests.length > 0 && (
          <section className="rounded-lg border border-line bg-white p-6 shadow-sm">
            <h2 className="mb-4 font-serif text-2xl text-deep">Pending join requests</h2>
            <div className="space-y-3">
              {requests.map((req) => (
                <div key={req.id} className="flex flex-col gap-3 rounded-lg border border-line bg-mint-soft p-4 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <p className="font-semibold text-deep">{req.profile?.full_name || 'Unknown user'}</p>
                    <p className="text-[14px] text-muted">{req.profile?.email}</p>
                  </div>
                  <div className="flex gap-2">
                    <Button size="sm" leftIcon={<Check size={14} />} onClick={() => void approveRequest(req)} loading={busyId === req.id}>Approve</Button>
                    <Button size="sm" variant="danger" leftIcon={<X size={14} />} onClick={() => void denyRequest(req)} disabled={busyId === req.id}>Deny</Button>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        <section>
          <div className="mb-6 flex flex-col items-start justify-between gap-4 md:flex-row md:items-center">
            <div>
              <h2 className="font-serif text-3xl text-deep">Organisation members</h2>
              <p className="mt-1 text-[15px] text-muted">People who have access to this library.</p>
            </div>
            <div className="w-full md:w-72"><SearchBar placeholder="Search members..." value={search} onChange={setSearch} /></div>
          </div>

          <div className="overflow-hidden rounded-lg border border-line bg-white shadow-sm">
            {loading ? (
              <p className="p-8 text-center text-muted">Loading memberships…</p>
            ) : !adminOrganisationIds.length ? (
              <p className="p-8 text-center text-muted">Your account has no active organisation-admin membership.</p>
            ) : filteredMembers.length === 0 ? (
              <div className="p-12 text-center">
                <UserPlus className="mx-auto text-brand" />
                <h3 className="mt-3 text-lg font-semibold">No members found</h3>
                <p className="mt-1 text-muted">There are no matching membership records.</p>
              </div>
            ) : (
              <DataTable columns={memberColumns} rows={filteredMembers} getRowKey={(r: MemberRow) => r.id} caption="Organisation members" />
            )}
          </div>
        </section>
      </main>

      <ConfirmationDialog
        open={!!confirmSuspend}
        title="Suspend member"
        description={`Suspend ${confirmSuspend?.profile?.full_name || 'this member'}? They will lose access to the library until reactivated.`}
        tone="danger"
        confirmLabel="Suspend"
        onConfirm={() => { const m = confirmSuspend; setConfirmSuspend(null); if (m) void updateMember(m.id, { status: 'suspended' }); }}
        onCancel={() => setConfirmSuspend(null)}
      />
      <ToastNotification open={!!toast} message={toast?.message ?? ''} variant={toast?.variant ?? 'info'} onClose={() => setToast(null)} placement="top-right" />
    </div>
  );
}
