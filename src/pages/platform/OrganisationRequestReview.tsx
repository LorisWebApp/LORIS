import { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, ClipboardList, Clock, X } from 'lucide-react';
import { Button, ConfirmationDialog, Modal, SearchBar } from '../../modules/group-b/shared';
import { PlatformHero, STATUS_TONE, initials, typeTone } from './PlatformHero';
import { decideOrganisationRequest, getPlatformDashboard, sendOrganisationDecisionEmail, sendOrganisationDetailsRequestEmail, type PlatformDashboardData } from '../../services/platform.service';

type RequestRow = PlatformDashboardData['requests'][number];
type HistoryFilter = 'all' | 'pending' | 'reviewed';
const HISTORY_LIMIT = 25;

function field(value: unknown): string {
  if (value === null || value === undefined || value === '') return '—';
  return String(value);
}

function formatDateTime(value: string | null | undefined): string {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? '—'
    : new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}

function decisionLabel(status: RequestRow['status']): string {
  if (status === 'approved') return 'Accepted';
  if (status === 'rejected') return 'Rejected';
  return 'Pending review';
}

function locationLabel(request: RequestRow): string {
  return [request.type, request.city_town, request.country].filter(Boolean).join(' · ') || '—';
}

function DetailField({ label, value }: { label: string; value: unknown }) {
  return (
    <div className="min-w-0">
      <p className="text-sm text-muted">{label}</p>
      <p className="mt-0.5 break-words text-lg text-deep">{field(value)}</p>
    </div>
  );
}

export default function OrganisationRequestReview() {
  const [requests, setRequests] = useState<RequestRow[]>([]);
  const [requestTotal, setRequestTotal] = useState(0);
  const [pendingTotal, setPendingTotal] = useState(0);
  const [filter, setFilter] = useState<HistoryFilter>('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [detailsRequestOpen, setDetailsRequestOpen] = useState(false);
  const [detailsMessage, setDetailsMessage] = useState('');
  const [rejectingRequest, setRejectingRequest] = useState<RequestRow | null>(null);
  const [rejectionReason, setRejectionReason] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [search, setSearch] = useState('');
  const [acceptingRequest, setAcceptingRequest] = useState<RequestRow | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await getPlatformDashboard();
      setRequests(data.requests);
      setRequestTotal(data.requestTotal);
      setPendingTotal(data.pendingTotal);
      setSelectedId((current) =>
        data.requests.some((request) => request.id === current)
          ? current
          : (data.requests.find((request) => request.status === 'pending') ?? data.requests[0])?.id ?? null,
      );
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Unable to load registration requests.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  async function loadOlderRequests() {
    if (loadingMore || requests.length >= requestTotal) return;
    setLoadingMore(true);
    setError('');
    try {
      const data = await getPlatformDashboard(requests.length);
      setRequests((current) => {
        const loadedIds = new Set(current.map((request) => request.id));
        return [...current, ...data.requests.filter((request) => !loadedIds.has(request.id))];
      });
      setRequestTotal(data.requestTotal);
      setPendingTotal(data.pendingTotal);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Unable to load older requests.');
    } finally {
      setLoadingMore(false);
    }
  }

  const visibleRequests = useMemo(() => {
    const q = search.trim().toLowerCase();
    return requests.filter((request) => {
      if (filter === 'pending' && request.status !== 'pending') return false;
      if (filter === 'reviewed' && request.status === 'pending') return false;
      return !q || [request.organisation_name, request.email, request.city_town, request.country, request.type].some((v) => String(v ?? '').toLowerCase().includes(q));
    });
  }, [filter, requests, search]);

  const selectedRequest = visibleRequests.find((request) => request.id === selectedId) ?? null;
  const reviewedTotal = Math.max(0, requestTotal - pendingTotal);
  const counts: Record<HistoryFilter, number> = {
    all: requestTotal,
    pending: pendingTotal,
    reviewed: reviewedTotal,
  };

  function changeFilter(next: HistoryFilter) {
    setFilter(next);
    setDetailsRequestOpen(false);
    setDetailsMessage('');
    const nextRequests = requests.filter((request) => {
      if (next === 'pending') return request.status === 'pending';
      if (next === 'reviewed') return request.status === 'approved' || request.status === 'rejected';
      return true;
    });
    setSelectedId((current) => nextRequests.some((request) => request.id === current)
      ? current
      : (nextRequests.find((request) => request.status === 'pending') ?? nextRequests[0])?.id ?? null);
  }

  async function review(request: RequestRow, decision: 'approved' | 'rejected', notes: string | null = null) {
    const label = decision === 'approved' ? 'accept' : 'reject';
    if (decision === 'rejected' && !notes?.trim()) {
      setError('Enter a reason for rejecting this request.');
      return;
    }
    setDetailsRequestOpen(false);
    setDetailsMessage('');
    setBusyId(request.id);
    setError('');
    setNotice('');
    try {
      await decideOrganisationRequest(request.id, decision, notes?.trim() || null);
      let emailNote = '';
      try {
        const emailResult = await sendOrganisationDecisionEmail(request.id);
        emailNote = emailResult.sent
          ? ' The applicant has been emailed.'
          : ` The email was not sent${emailResult.reason ? `: ${emailResult.reason}` : '.'}`;
      } catch (emailError) {
        emailNote = ` The email could not be sent: ${emailError instanceof Error ? emailError.message : 'Please try again.'}`;
      }
      setFilter('reviewed');
      setSelectedId(request.id);
      setRejectingRequest(null);
      setRejectionReason('');
      setNotice(`Request ${decision === 'approved' ? 'accepted' : 'rejected'}.${emailNote}`);
      const requestIndex = requests.findIndex((item) => item.id === request.id);
      const offset = Math.floor(Math.max(0, requestIndex) / HISTORY_LIMIT) * HISTORY_LIMIT;
      try {
        const data = await getPlatformDashboard(offset);
        const refreshedRows = new Map(data.requests.map((item) => [item.id, item]));
        setRequests((current) => current.map((item) => refreshedRows.get(item.id) ?? item));
        setRequestTotal(data.requestTotal);
        setPendingTotal(data.pendingTotal);
      } catch {
        setError('The decision was saved, but the request history could not refresh. Reopen this tab to see the latest status.');
      }
    } catch (reviewError) {
      setError(`Could not ${label} the request: ${reviewError instanceof Error ? reviewError.message : 'Please try again.'}`);
    } finally {
      setBusyId(null);
    }
  }

  async function requestMoreDetails(request: RequestRow) {
    const message = detailsMessage.trim();
    if (!message) {
      setError('Write the additional information needed before sending the email.');
      return;
    }
    setBusyId(request.id);
    setError('');
    setNotice('');
    try {
      const result = await sendOrganisationDetailsRequestEmail(request.id, message);
      if (!result.sent) {
        setError(`The email was not sent${result.reason ? `: ${result.reason}` : '.'}`);
        return;
      }
      setDetailsRequestOpen(false);
      setDetailsMessage('');
      setNotice(`A request for more information was emailed to ${field(request.email)}.`);
      await load();
    } catch (sendError) {
      setError(`Could not send the email: ${sendError instanceof Error ? sendError.message : 'Please try again.'}`);
    } finally {
      setBusyId(null);
    }
  }

  const tabLabel = (tab: HistoryFilter) => `${tab === 'all' ? 'All' : tab === 'pending' ? 'Pending' : 'Reviewed'} (${counts[tab]})`;
  const badge = (status: RequestRow['status']) => STATUS_TONE[status].badge;
  const busy = selectedRequest ? busyId === selectedRequest.id : false;

  return (
    <div className="min-h-screen bg-mint pb-16">
      <PlatformHero
        title="Organisation requests"
        description="Review applications from organisations that want to join LORIS."
        stats={[
          { icon: <Clock size={22} />, label: 'Awaiting review', value: loading && !requests.length ? '—' : pendingTotal },
          { icon: <Check size={22} />, label: 'Reviewed', value: loading && !requests.length ? '—' : reviewedTotal },
          { icon: <ClipboardList size={22} />, label: 'All requests', value: loading && !requests.length ? '—' : requestTotal },
        ]}
      />

      <main className="mx-auto max-w-[1600px] space-y-6 px-4 py-8 sm:px-6 lg:px-10">
        {error && !rejectingRequest && <div className="rounded-lg border border-rose-text/30 bg-rose-bg p-4 text-rose-text" role="alert">{error}</div>}
        {notice && <div className="rounded-lg border border-brand/30 bg-badge/40 p-4 text-brand-text" role="status">{notice}</div>}

        <div className="grid items-start gap-5 lg:grid-cols-[minmax(320px,430px)_minmax(0,1fr)]">
          <aside className="overflow-hidden rounded-xl border border-line bg-white shadow-sm" aria-label="Request list">
            <div className="space-y-3 border-b border-line bg-mint-soft p-4">
              <div className="grid grid-cols-3 gap-1 rounded-lg bg-mint p-1" role="tablist" aria-label="Filter requests">
                {(['pending', 'reviewed', 'all'] as const).map((tab) => (
                  <button key={tab} type="button" role="tab" aria-selected={filter === tab} onClick={() => changeFilter(tab)} className={`rounded-md px-2 py-2 text-sm font-semibold transition ${filter === tab ? 'bg-deep text-white shadow-sm' : 'text-brand-text hover:bg-white/70'}`}>{tabLabel(tab)}</button>
                ))}
              </div>
              <SearchBar placeholder="Search requests…" value={search} onChange={setSearch} />
            </div>

            <div className="max-h-[640px] divide-y divide-line overflow-y-auto">
              {loading && !requests.length ? <p className="p-5 text-sm text-muted" role="status">Loading requests…</p>
                : visibleRequests.length === 0 ? <p className="p-5 text-sm text-muted">No {filter === 'all' ? '' : `${filter} `}requests found.</p>
                : visibleRequests.map((request) => {
                  const selected = request.id === selectedRequest?.id;
                  const tone = typeTone(String(request.type ?? ''));
                  return (
                    <button key={request.id} type="button" onClick={() => { setSelectedId(request.id); setDetailsRequestOpen(false); setDetailsMessage(''); setError(''); }} aria-pressed={selected} className={`flex w-full items-start gap-3 border-l-[6px] p-4 text-left transition ${selected ? 'bg-badge/40' : 'bg-white hover:bg-mint-soft'}`} style={{ borderLeftColor: STATUS_TONE[request.status].spine }}>
                      <span aria-hidden="true" className="grid size-10 shrink-0 place-items-center rounded-lg text-sm font-semibold text-white" style={{ backgroundColor: tone.spine }}>{initials(String(request.organisation_name ?? ''))}</span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-start justify-between gap-3">
                          <span className="min-w-0 font-semibold text-deep">{field(request.organisation_name)}</span>
                          <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${badge(request.status)}`}>{decisionLabel(request.status)}</span>
                        </span>
                        <span className="mt-1 block text-sm text-muted">{locationLabel(request)}</span>
                        <span className="mt-0.5 block text-xs text-muted">{formatDateTime(request.created_at)}</span>
                      </span>
                    </button>
                  );
                })}
            </div>

            <footer className="border-t border-line bg-mint-soft p-4 text-sm text-muted">
              <p>{loading ? 'Loading requests…' : `Showing ${visibleRequests.length} of ${requests.length} loaded`}</p>
              {requestTotal > requests.length && (
                <button type="button" disabled={loadingMore} onClick={() => void loadOlderRequests()} className="mt-2 font-semibold text-brand-text hover:underline disabled:opacity-60">{loadingMore ? 'Loading older requests…' : 'Load older requests'}</button>
              )}
            </footer>
          </aside>

          <section className="overflow-hidden rounded-xl border border-line bg-white shadow-sm" aria-label="Selected organisation request">
            {loading && !requests.length ? <p className="p-8 text-muted" role="status">Loading registration requests…</p> : selectedRequest ? (
              <>
                <header className="relative border-b border-line bg-mint-soft p-5 pl-8 sm:p-6 sm:pl-9">
                  <span aria-hidden="true" className="absolute inset-y-0 left-0 w-2" style={{ backgroundColor: STATUS_TONE[selectedRequest.status].spine }} />
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <span className={`rounded-full px-3 py-1 text-sm font-semibold ${badge(selectedRequest.status)}`}>{decisionLabel(selectedRequest.status)}</span>
                    <span className="text-sm text-muted">Request #{selectedRequest.id.slice(0, 8)} · {formatDateTime(selectedRequest.created_at)}</span>
                  </div>
                  <div className="mt-4 flex items-center gap-4">
                    <span aria-hidden="true" className="grid size-14 shrink-0 place-items-center rounded-xl text-xl font-semibold text-white" style={{ backgroundColor: typeTone(String(selectedRequest.type ?? '')).spine }}>{initials(String(selectedRequest.organisation_name ?? ''))}</span>
                    <div className="min-w-0">
                      <h2 className="break-words text-3xl font-semibold text-deep">{field(selectedRequest.organisation_name)}</h2>
                      <p className="mt-0.5 text-sm text-muted">Organisation registration</p>
                    </div>
                  </div>
                </header>

                <div className="grid grid-cols-1 gap-x-8 gap-y-5 border-b border-line p-5 sm:grid-cols-2 sm:p-6">
                  <DetailField label="Email address" value={selectedRequest.email} />
                  <DetailField label="Organisation type" value={selectedRequest.type} />
                  <DetailField label="Country" value={selectedRequest.country} />
                  <DetailField label="Province / state" value={selectedRequest.province_state} />
                  <DetailField label="City / town" value={selectedRequest.city_town} />
                  <DetailField label="Postal code" value={selectedRequest.postal_code} />
                  <DetailField label="Submitted by" value={selectedRequest.submitted_by_name} />
                </div>

                {selectedRequest.status === 'pending' ? (
                  <div className="bg-amber-50/60 p-5 sm:p-6">
                    <p className="mb-4 text-lg font-semibold text-deep">Your decision</p>
                    <div className="flex flex-wrap gap-3">
                      <Button leftIcon={<Check size={16} />} disabled={busy} onClick={() => setAcceptingRequest(selectedRequest)}>Accept request</Button>
                      <Button variant="danger" leftIcon={<X size={16} />} disabled={busy} onClick={() => { setRejectingRequest(selectedRequest); setRejectionReason(''); setError(''); }}>Reject request</Button>
                      <Button variant="outline" disabled={busy} aria-expanded={detailsRequestOpen} aria-controls="details-request-form" onClick={() => { setDetailsRequestOpen((open) => !open); setError(''); }}>Ask for details</Button>
                    </div>
                  {detailsRequestOpen && (
                    <form id="details-request-form" className="mt-5 max-w-2xl space-y-3 rounded-lg border border-line bg-mint-soft p-4" onSubmit={(event) => { event.preventDefault(); void requestMoreDetails(selectedRequest); }}>
                      <label htmlFor="details-request-message" className="block text-sm font-medium text-deep">What information should the applicant provide?</label>
                      <textarea id="details-request-message" value={detailsMessage} onChange={(event) => setDetailsMessage(event.target.value)} maxLength={3000} rows={4} required className="w-full rounded-lg border border-line bg-white p-3 text-deep placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-brand/30" placeholder="Describe the additional information needed…" />
                      <p className="text-right text-xs text-muted">{detailsMessage.length}/3000</p>
                      <div className="flex flex-wrap gap-3">
                        <Button type="submit" loading={busy} disabled={!detailsMessage.trim()}>Send email</Button>
                        <Button type="button" variant="text" disabled={busy} onClick={() => { setDetailsRequestOpen(false); setDetailsMessage(''); }}>Cancel</Button>
                      </div>
                    </form>
                  )}
                </div>
              ) : (
                <div className="space-y-3 p-5 sm:p-6" aria-live="polite" style={{ backgroundColor: selectedRequest.status === 'approved' ? '#ecf8f3' : '#fdf1f1' }}>
                  <p className={`font-semibold ${selectedRequest.status === 'approved' ? 'text-emerald-700' : 'text-rose-700'}`}>Decision: {decisionLabel(selectedRequest.status)}</p>
                  <p className="text-sm text-muted">Reviewed {formatDateTime(selectedRequest.reviewed_at)}</p>
                  {selectedRequest.review_notes && <div><p className="text-sm text-muted">{selectedRequest.status === 'rejected' ? 'Reason for rejection' : 'Review notes'}</p><p className="mt-1 whitespace-pre-wrap text-deep">{selectedRequest.review_notes}</p></div>}
                </div>
              )}

              {(selectedRequest.followups?.length ?? 0) > 0 && (
                <section className="border-t border-line p-5 sm:p-6" aria-label="Applicant follow-up">
                  <h3 className="text-lg font-semibold text-deep">Additional information history</h3>
                  <div className="mt-4 space-y-4">
                    {selectedRequest.followups?.map((followup, index) => (
                      <article key={followup.id} className="rounded-lg border border-line bg-mint-soft p-4">
                        <p className="text-xs font-medium text-muted">Request {index + 1} · Asked {formatDateTime(followup.asked_at)}</p>
                        <p className="mt-3 text-sm font-semibold text-brand-text">Platform manager’s question</p>
                        <p className="mt-1 whitespace-pre-wrap break-words text-deep">{followup.question}</p>
                        <p className="mt-4 text-sm font-semibold text-brand-text">Applicant’s response</p>
                        <p className="mt-1 whitespace-pre-wrap break-words text-ink/80">{followup.response || 'Waiting for the applicant to respond.'}</p>
                        {followup.responded_at && <p className="mt-2 text-xs text-muted">Received {formatDateTime(followup.responded_at)}</p>}
                      </article>
                    ))}
                  </div>
                  <button type="button" onClick={() => void load()} disabled={loading} className="mt-4 text-sm font-semibold text-brand-text underline underline-offset-4 hover:text-deep disabled:opacity-60">{loading ? 'Checking…' : 'Check for updated responses'}</button>
                </section>
              )}
            </>
          ) : (
            <div className="p-8"><h2 className="text-2xl font-semibold text-deep">No request selected</h2><p className="mt-2 text-muted">{requests.length ? 'Choose a request from the list to review it.' : 'There are no registration requests yet.'}</p></div>
          )}
        </section>
      </div>
      </main>

      <ConfirmationDialog
        open={!!acceptingRequest}
        title="Accept this organisation?"
        description={`${field(acceptingRequest?.organisation_name)} will be created and the applicant will be able to administer it.`}
        confirmLabel="Accept request"
        loading={!!acceptingRequest && busyId === acceptingRequest.id}
        onConfirm={() => { const request = acceptingRequest; setAcceptingRequest(null); if (request) void review(request, 'approved'); }}
        onCancel={() => setAcceptingRequest(null)}
      />

      <Modal
        open={!!rejectingRequest}
        onClose={() => { setRejectingRequest(null); setRejectionReason(''); setError(''); }}
        dismissible={!rejectingRequest || busyId !== rejectingRequest.id}
        title="Reject this request?"
        description={`The reason will be saved with the request and included in the email to ${field(rejectingRequest?.email)}.`}
        actions={rejectingRequest && (
          <>
            <Button variant="text" disabled={busyId === rejectingRequest.id} onClick={() => { setRejectingRequest(null); setRejectionReason(''); setError(''); }}>Cancel</Button>
            <Button variant="danger" loading={busyId === rejectingRequest.id} disabled={!rejectionReason.trim()} onClick={() => void review(rejectingRequest, 'rejected', rejectionReason)}>Reject and email applicant</Button>
          </>
        )}
      >
        <label htmlFor="rejection-reason" className="block text-sm font-medium text-deep">Reason for rejection <span className="text-rose-text">(required)</span>
          <textarea id="rejection-reason" value={rejectionReason} onChange={(event) => setRejectionReason(event.target.value)} maxLength={4000} rows={5} required autoFocus className="mt-2 w-full rounded-lg border border-line bg-white p-3 text-deep placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-brand/30" placeholder="Explain why the request is being rejected…" />
        </label>
        {error && <p role="alert" className="mt-3 rounded-lg border border-rose-text/30 bg-rose-bg p-3 text-sm text-rose-text">{error}</p>}
      </Modal>
    </div>
  );
}
