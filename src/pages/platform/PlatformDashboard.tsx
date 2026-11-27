import { useCallback, useEffect, useState } from 'react';
import { Activity, ArrowUpRight, Building2, Clock, ShieldCheck, Users } from 'lucide-react';
import { decideOrganisationRequest, getPlatformDashboard, sendOrganisationDecisionEmail } from '../../services/platform.service';
import { useAuth } from '../../modules/group-a/contexts/AuthContext';

type Organisation = Record<string, unknown> & { id: number };
type RequestRow = Record<string, unknown> & { id: string; status: string };
type PlatformView = 'dashboard' | 'organisations';

export default function PlatformDashboard({ view = 'dashboard' }: { view?: PlatformView }) {
  const { profile } = useAuth();
  const [organisations, setOrganisations] = useState<Organisation[]>([]);
  const [requests, setRequests] = useState<RequestRow[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [pendingTotal, setPendingTotal] = useState(0);
  const [requestTotal, setRequestTotal] = useState(0);
  const [orgTotal, setOrgTotal] = useState(0);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const [rejectingRequest, setRejectingRequest] = useState<RequestRow | null>(null);
  const [rejectionReason, setRejectionReason] = useState('');

  const load = useCallback(async () => {
    try {
      const data = await getPlatformDashboard();
      setOrganisations(data.organisations);
      setOrgTotal(data.organisationTotal);
      setRequests(data.requests);
      setRequestTotal(data.requestTotal);
      setPendingTotal(data.pendingTotal);
      setError('');
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Unable to load platform dashboard data.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  async function review(id: string, decision: 'approved' | 'rejected', notes: string | null = null) {
    const label = decision === 'approved' ? 'approve' : 'reject';
    if (decision === 'approved' && !window.confirm(`Are you sure you want to ${label} this organisation request?`)) return;
    if (decision === 'rejected' && !notes?.trim()) {
      setError('Enter a reason for rejecting this request.');
      return;
    }
    setBusyId(id); setNotice(''); setError('');
    try {
      await decideOrganisationRequest(id, decision, notes?.trim() || null);
      let emailNote = '';
      try {
        const emailResult = await sendOrganisationDecisionEmail(id);
        emailNote = emailResult.sent ? ' The applicant has been emailed.' : ` The email was not sent${emailResult.reason ? `: ${emailResult.reason}` : '.'}`;
      } catch {
        emailNote = ' The email could not be sent (server unreachable).';
      }
      setNotice(`Request ${decision}.${emailNote}`);
      setRejectingRequest(null);
      setRejectionReason('');
      await load();
    } catch (reviewError) {
      setError(`Could not ${label} the request: ${reviewError instanceof Error ? reviewError.message : 'Please try again.'}`);
    } finally {
      setBusyId(null);
    }
  }
  const managerName = profile?.full_name?.trim() || 'Platform Manager';
  const displayCount = (value: number) => loading ? '…' : value.toLocaleString();
  const pageHeading = view === 'organisations' ? 'Organisations' : `Welcome back, ${managerName}.`;

  return (
    <div className="min-h-[calc(100vh-73px)] bg-[#082F2A] text-white">
      <main className="mx-auto max-w-7xl space-y-8 px-6 py-10 sm:px-8">
        <header className="mb-10">
          <p className="mb-3 text-sm font-semibold uppercase tracking-[0.2em] text-[#A8E6D4]">{view === 'dashboard' ? 'Platform Administration' : 'Platform Management'}</p>
          <h1 className="text-4xl font-medium tracking-tight">{pageHeading}</h1>
          <p className="mt-5 max-w-3xl text-lg leading-relaxed text-gray-300 sm:text-xl">
            {view === 'organisations'
              ? 'Organisations registered on LORIS.'
              : "Here's an overview of the LORIS platform. Monitor organisations and registration requests from one place."}
          </p>
        </header>

        {view === 'dashboard' && <section className="mb-10 grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-3" aria-label="Platform summary">
          {[
            { label: 'Registered Organisations', value: orgTotal, detail: 'Organisations on LORIS', Icon: Building2, accent: 'mint' },
            { label: 'Registration Requests', value: requestTotal, detail: 'Requests received', Icon: Users, accent: 'mint' },
            { label: 'Pending Requests', value: pendingTotal, detail: 'Awaiting review', Icon: Clock, accent: 'amber' },
          ].map(({ label, value, detail, Icon, accent }) => (
            <article key={label} className="rounded-2xl border border-[#315C53] bg-[#123F38] p-6 transition-colors hover:border-[#A8E6D4]">
              <div className="flex items-start justify-between">
                <p className="text-sm font-semibold uppercase tracking-wide text-[#B5CFC8]">{label}</p>
                <span className={`rounded-xl p-3 ${accent === 'amber' ? 'bg-[#50432D]' : 'bg-[#1D5045]'}`}>
                  <Icon size={22} className={accent === 'amber' ? 'text-[#F6C98B]' : 'text-[#A8E6D4]'} />
                </span>
              </div>
              <p className="mt-5 font-serif text-4xl">{displayCount(value)}</p>
              <p className={`mt-2 text-sm ${accent === 'amber' ? 'text-[#F6C98B]' : 'text-[#A8E6D4]'}`}>{detail}</p>
            </article>
          ))}
        </section>}

        {error && <div role="alert" className="rounded-xl border border-red-500/40 bg-red-900/30 p-4 text-red-200">{error}<p className="mt-1 text-sm">If a table or function is missing, review and apply the additive migrations in database/migrations first.</p></div>}
        {notice && <div role="status" className="rounded-xl border border-[#315C53] bg-[#1D5045] p-4 text-[#A8E6D4]">{notice}</div>}

        {view === 'dashboard' && <section className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <article className="rounded-2xl border border-[#315C53] bg-[#123F38] p-7 lg:col-span-2">
            <div className="mb-6 flex items-center gap-3">
              <span className="rounded-xl bg-[#1D5045] p-3"><ShieldCheck size={24} className="text-[#A8E6D4]" /></span>
              <div><h2 className="text-xl font-semibold">Platform Overview</h2><p className="text-sm text-[#B5CFC8]">General platform information</p></div>
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="rounded-xl bg-[#0B342E] p-5"><p className="text-sm text-[#B5CFC8]">Platform Name</p><p className="mt-2 text-xl font-semibold">LORIS</p></div>
              <div className="rounded-xl bg-[#0B342E] p-5"><p className="text-sm text-[#B5CFC8]">System Status</p><div className="mt-2 flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-full bg-[#75D6AC]"/><p className="text-xl font-semibold">Operational</p></div></div>
              <div className="rounded-xl bg-[#0B342E] p-5"><p className="text-sm text-[#B5CFC8]">Platform Administrator</p><p className="mt-2 text-lg font-semibold">{managerName}</p></div>
              <div className="rounded-xl bg-[#0B342E] p-5"><p className="text-sm text-[#B5CFC8]">Platform Access</p><p className="mt-2 text-lg font-semibold">Administrator</p></div>
            </div>
          </article>

          <article className="rounded-2xl border border-[#315C53] bg-[#123F38] p-7">
            <h2 className="mb-2 text-xl font-semibold">Quick Actions</h2>
            <p className="mb-6 text-sm text-[#B5CFC8]">Common platform management tasks</p>
            <div className="space-y-3">
              <a href="#organisations" className="flex w-full items-center justify-between rounded-xl bg-[#0B342E] p-4 text-left transition-colors hover:bg-[#1D5045]">
                <span className="flex items-center gap-3"><Building2 size={20} className="text-[#A8E6D4]"/>Manage Organisations</span><ArrowUpRight size={18} className="text-[#B5CFC8]"/>
              </a>
              <a href="#requests" className="flex w-full items-center justify-between rounded-xl bg-[#0B342E] p-4 text-left transition-colors hover:bg-[#1D5045]">
                <span className="flex items-center gap-3"><Activity size={20} className="text-[#F6C98B]"/>Review Requests</span><ArrowUpRight size={18} className="text-[#B5CFC8]"/>
              </a>
            </div>
          </article>
        </section>}

        {view === 'dashboard' && <section id="requests" className="scroll-mt-8 overflow-hidden rounded-2xl border border-[#315C53] bg-[#123F38]">
          <div className="border-b border-[#315C53] p-5"><h2 className="text-xl font-semibold">Recent Organisation Registrations</h2></div>
          {loading ? <p className="p-6 text-[#B5CFC8]">Loading…</p> : requests.length === 0 ? <p className="p-6 text-[#B5CFC8]">No registration requests found.</p> :
            <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead className="bg-[#0B342E] text-[#A8E6D4]"><tr><th className="p-4">Organisation</th><th className="p-4">Email</th><th className="p-4">Status</th><th className="p-4">Submitted</th><th className="p-4">Action</th></tr></thead><tbody>{requests.map((r) => <tr key={r.id} className="border-t border-[#315C53]"><td className="p-4">{String(r.organisation_name ?? '—')}</td><td className="p-4">{String(r.email ?? '—')}</td><td className="p-4 capitalize">{r.status}</td><td className="p-4">{String(r.created_at ?? '—')}</td><td className="p-4">{r.status === 'pending' ? <span className="flex gap-2"><button disabled={busyId === r.id} onClick={() => void review(r.id, 'approved')} className="rounded-lg bg-[#1D5045] px-3 py-1.5 text-white disabled:opacity-50">Approve</button><button disabled={busyId === r.id} onClick={() => { setRejectingRequest(r); setRejectionReason(''); setError(''); }} className="rounded-lg border border-[#52766D] px-3 py-1.5 disabled:opacity-50">Reject</button></span> : <span className="text-[#B5CFC8]">—</span>}</td></tr>)}</tbody></table></div>}
        </section>}

        {(view === 'dashboard' || view === 'organisations') && <section id="organisations" className="scroll-mt-8 overflow-hidden rounded-2xl border border-[#315C53] bg-[#123F38]">
          <div className="border-b border-[#315C53] p-5"><h2 className="text-xl font-semibold">Organisations</h2></div>
          {loading ? <p className="p-6 text-[#B5CFC8]">Loading…</p> : organisations.length === 0 ? <p className="p-6 text-[#B5CFC8]">No organisations have been approved yet.</p> :
            <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead className="bg-[#0B342E] text-[#A8E6D4]"><tr><th className="p-4">Name</th><th className="p-4">Type</th><th className="p-4">Email</th><th className="p-4">Location</th></tr></thead><tbody>{organisations.map((o) => <tr key={o.id} className="border-t border-[#315C53]"><td className="p-4">{String(o['organisation name'] ?? '—')}</td><td className="p-4">{String(o.type ?? '—')}</td><td className="p-4">{String(o.email ?? '—')}</td><td className="p-4">{[o['city/town'], o['province/state'], o.country].filter(Boolean).map(String).join(', ') || '—'}</td></tr>)}</tbody></table></div>}
        </section>}
        {rejectingRequest && <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4" role="presentation">
          <form role="alertdialog" aria-modal="true" aria-labelledby="dashboard-reject-title" className="w-full max-w-lg space-y-4 rounded-xl border border-[#315C53] bg-[#123F38] p-6 text-white shadow-2xl" onSubmit={(event) => { event.preventDefault(); void review(rejectingRequest.id, 'rejected', rejectionReason); }}>
            <div><h2 id="dashboard-reject-title" className="text-xl font-medium">Reject this request?</h2><p className="mt-2 text-sm text-[#B5CFC8]">The reason will be saved with the request and included in the email to {String(rejectingRequest.email ?? 'the applicant')}.</p></div>
            <label htmlFor="dashboard-rejection-reason" className="block text-sm font-medium">Reason for rejection <span className="text-[#F6C98B]">(required)</span>
              <textarea id="dashboard-rejection-reason" value={rejectionReason} onChange={(event) => setRejectionReason(event.target.value)} maxLength={4000} rows={5} required autoFocus className="mt-2 w-full rounded-lg border border-[#315C53] bg-[#0B342E] p-3 text-white placeholder:text-[#B5CFC8] focus:outline-none focus:ring-2 focus:ring-[#A8E6D4]" placeholder="Explain why the request is being rejected…" />
            </label>
            {error && <p role="alert" className="rounded-lg border border-[#F6C98B]/50 bg-[#50432D] p-3 text-sm text-[#F6C98B]">{error}</p>}
            <div className="flex justify-end gap-3"><button type="button" disabled={busyId === rejectingRequest.id} onClick={() => { setRejectingRequest(null); setRejectionReason(''); setError(''); }} className="min-h-10 rounded-lg border border-[#315C53] px-5 py-2 font-semibold text-[#B5CFC8] hover:bg-[#0B342E] disabled:opacity-60">Cancel</button><button type="submit" disabled={busyId === rejectingRequest.id || !rejectionReason.trim()} className="min-h-10 rounded-lg border border-[#50432D] bg-[#50432D] px-5 py-2 font-semibold text-[#F6C98B] hover:bg-[#66553A] disabled:cursor-wait disabled:opacity-60">{busyId === rejectingRequest.id ? 'Rejecting…' : 'Reject and email applicant'}</button></div>
          </form>
        </div>}
      </main>
    </div>
  );
}
