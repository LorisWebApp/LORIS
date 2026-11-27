import { useCallback, useEffect, useMemo, useState } from 'react';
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
      <p className="text-sm text-[#B5CFC8]">{label}</p>
      <p className="mt-1 break-words text-base text-white">{field(value)}</p>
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

  const visibleRequests = useMemo(() => requests.filter((request) => {
    if (filter === 'pending') return request.status === 'pending';
    if (filter === 'reviewed') return request.status === 'approved' || request.status === 'rejected';
    return true;
  }), [filter, requests]);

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
    if (decision === 'approved' && !window.confirm(`Are you sure you want to ${label} this organisation request?`)) return;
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

  return (
    <div className="min-h-[calc(100vh-73px)] bg-[#082F2A] p-4 sm:p-6 lg:p-8">
      <div className="mx-auto grid max-w-[1600px] items-start gap-5 lg:grid-cols-[minmax(0,1.65fr)_minmax(340px,1fr)]">
        <section className="overflow-hidden rounded-xl border border-[#315C53] bg-[#123F38] text-white" aria-label="Selected organisation request">
          {loading && !requests.length ? (
            <p className="p-8 text-[#B5CFC8]" role="status">Loading registration requests…</p>
          ) : selectedRequest ? (
            <>
              <header className="border-b border-[#315C53] p-5 sm:p-6">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <span className={`rounded-md px-3 py-1.5 text-sm font-semibold ${selectedRequest.status === 'pending' ? 'bg-[#50432D] text-[#F6C98B]' : selectedRequest.status === 'approved' ? 'bg-[#B0EFE5] text-[#082F2A]' : 'bg-[#0B342E] text-[#F6C98B]'}`}>
                    {decisionLabel(selectedRequest.status)}
                  </span>
                  <span className="text-sm text-[#B5CFC8]">Request #{selectedRequest.id.slice(0, 8)} · {formatDateTime(selectedRequest.created_at)}</span>
                </div>
                <h1 className="mt-5 text-2xl font-medium sm:text-3xl">{field(selectedRequest.organisation_name)}</h1>
                <p className="mt-2 text-sm text-[#B5CFC8]">Organisation registration</p>
              </header>

              <div className="grid grid-cols-1 gap-x-8 gap-y-6 border-b border-[#315C53] p-5 sm:grid-cols-2 sm:p-6">
                <DetailField label="Organisation name" value={selectedRequest.organisation_name} />
                <DetailField label="Email address" value={selectedRequest.email} />
                <DetailField label="Organisation type" value={selectedRequest.type} />
                <DetailField label="Country" value={selectedRequest.country} />
                <DetailField label="Province / state" value={selectedRequest.province_state} />
                <DetailField label="City / town" value={selectedRequest.city_town} />
                <DetailField label="Postal code" value={selectedRequest.postal_code} />
                <DetailField label="Submitted by" value={selectedRequest.submitted_by_name} />
              </div>

              {selectedRequest.status === 'pending' ? (
                <div className="p-5 sm:p-6">
                  <p className="mb-4 text-sm font-medium text-white">Choose how to proceed</p>
                  <div className="flex flex-wrap gap-3">
                    <button type="button" disabled={busyId === selectedRequest.id} onClick={() => void review(selectedRequest, 'approved')} className="min-h-11 rounded-lg border border-[#B0EFE5] bg-[#B0EFE5] px-6 py-3 font-semibold text-[#082F2A] transition hover:bg-[#A8E6D4] disabled:cursor-wait disabled:opacity-60">Accept request</button>
                    <button type="button" disabled={busyId === selectedRequest.id} onClick={() => { setRejectingRequest(selectedRequest); setRejectionReason(''); setError(''); }} className="min-h-11 rounded-lg border border-[#50432D] bg-[#50432D] px-6 py-3 font-semibold text-[#F6C98B] transition hover:bg-[#66553A] disabled:cursor-wait disabled:opacity-60">Reject request</button>
                    <button type="button" disabled={busyId === selectedRequest.id} onClick={() => { setDetailsRequestOpen((open) => !open); setError(''); }} aria-expanded={detailsRequestOpen} aria-controls="details-request-form" className="min-h-11 rounded-lg border border-[#315C53] bg-[#1D5045] px-6 py-3 font-semibold text-[#B5CFC8] transition hover:bg-[#245b4e] disabled:cursor-wait disabled:opacity-60">Ask for details</button>
                  </div>
                  {detailsRequestOpen && (
                    <form id="details-request-form" className="mt-5 max-w-2xl space-y-3 rounded-lg border border-[#315C53] bg-[#0B342E] p-4" onSubmit={(event) => { event.preventDefault(); void requestMoreDetails(selectedRequest); }}>
                      <label htmlFor="details-request-message" className="block text-sm font-medium text-white">What information should the applicant provide?</label>
                      <textarea id="details-request-message" value={detailsMessage} onChange={(event) => setDetailsMessage(event.target.value)} maxLength={3000} rows={4} required className="w-full rounded-lg border border-[#315C53] bg-[#123F38] p-3 text-white placeholder:text-[#B5CFC8] focus:outline-none focus:ring-2 focus:ring-[#A8E6D4]" placeholder="Describe the additional information needed…" />
                      <p className="text-right text-xs text-[#B5CFC8]">{detailsMessage.length}/3000</p>
                      <div className="flex flex-wrap gap-3">
                        <button type="submit" disabled={busyId === selectedRequest.id || !detailsMessage.trim()} className="min-h-10 rounded-lg border border-[#B0EFE5] bg-[#B0EFE5] px-5 py-2 font-semibold text-[#082F2A] transition hover:bg-[#A8E6D4] disabled:cursor-wait disabled:opacity-60">{busyId === selectedRequest.id ? 'Sending…' : 'Send email'}</button>
                        <button type="button" disabled={busyId === selectedRequest.id} onClick={() => { setDetailsRequestOpen(false); setDetailsMessage(''); }} className="min-h-10 rounded-lg border border-[#315C53] bg-[#1D5045] px-5 py-2 font-semibold text-[#B5CFC8] transition hover:bg-[#245b4e] disabled:opacity-60">Cancel</button>
                      </div>
                    </form>
                  )}
                </div>
              ) : (
                <div className="space-y-3 p-5 sm:p-6" aria-live="polite">
                  <p className={`font-semibold ${selectedRequest.status === 'approved' ? 'text-[#B0EFE5]' : 'text-[#F6C98B]'}`}>
                    Decision: {decisionLabel(selectedRequest.status)}
                  </p>
                  <p className="text-sm text-[#B5CFC8]">Reviewed {formatDateTime(selectedRequest.reviewed_at)}</p>
                  {selectedRequest.review_notes && <div><p className="text-sm text-[#B5CFC8]">{selectedRequest.status === 'rejected' ? 'Reason for rejection' : 'Review notes'}</p><p className="mt-1 whitespace-pre-wrap text-white">{selectedRequest.review_notes}</p></div>}
                </div>
              )}

              {(selectedRequest.followups?.length ?? 0) > 0 && (
                <section className="border-t border-[#315C53] p-5 sm:p-6" aria-label="Applicant follow-up">
                  <h2 className="text-lg font-medium text-white">Additional information history</h2>
                  <div className="mt-4 space-y-4">
                    {selectedRequest.followups?.map((followup, index) => (
                      <article key={followup.id} className="rounded-lg border border-[#315C53] bg-[#0B342E] p-4">
                        <p className="text-xs font-medium text-[#B5CFC8]">Request {index + 1} · Asked {formatDateTime(followup.asked_at)}</p>
                        <p className="mt-3 text-sm font-semibold text-[#A8E6D4]">Platform manager’s question</p>
                        <p className="mt-2 whitespace-pre-wrap break-words text-white">{followup.question}</p>
                        <p className="mt-5 text-sm font-semibold text-[#A8E6D4]">Applicant’s response</p>
                        <p className="mt-2 whitespace-pre-wrap break-words text-[#B5CFC8]">
                          {followup.response || 'Waiting for the applicant to respond.'}
                        </p>
                        {followup.responded_at && (
                          <p className="mt-2 text-xs text-[#B5CFC8]">Received {formatDateTime(followup.responded_at)}</p>
                        )}
                      </article>
                    ))}
                  </div>
                  <button type="button" onClick={() => void load()} disabled={loading} className="mt-4 text-sm font-semibold text-[#A8E6D4] underline underline-offset-4 hover:text-white disabled:opacity-60">
                    {loading ? 'Checking…' : 'Check for updated responses'}
                  </button>
                </section>
              )}
            </>
          ) : (
            <div className="p-8">
              <h1 className="text-2xl font-medium">No registration requests</h1>
              <p className="mt-2 text-[#B5CFC8]">There are no requests in this history filter.</p>
            </div>
          )}
          {error && <div className="m-5 rounded-lg border border-[#F6C98B]/50 bg-[#50432D] p-4 text-[#F6C98B]" role="alert">{error}</div>}
          {notice && <div className="m-5 rounded-lg border border-[#315C53] bg-[#1D5045] p-4 text-[#B0EFE5]" role="status">{notice}</div>}
        </section>

        <aside className="overflow-hidden rounded-xl border border-[#315C53] bg-[#123F38] text-white" aria-label="Registration history">
          <header className="border-b border-[#315C53] p-5">
            <div className="flex items-baseline justify-between gap-3">
              <h2 className="text-2xl font-medium">Registration history</h2>
              <span className="shrink-0 text-sm text-[#A8E6D4]">{requestTotal} {requestTotal === 1 ? 'request' : 'requests'}</span>
            </div>
            <p className="mt-2 text-sm text-[#B5CFC8]">Organisation registration requests</p>
          </header>

          <div className="grid grid-cols-3 gap-1 border-b border-[#315C53] p-4" role="tablist" aria-label="Filter registration history">
            {(['all', 'pending', 'reviewed'] as const).map((tab) => (
              <button key={tab} type="button" role="tab" aria-selected={filter === tab} onClick={() => changeFilter(tab)} className={`rounded-md px-2 py-2 text-sm capitalize transition ${filter === tab ? 'bg-[#1D5045] text-[#A8E6D4]' : 'text-[#B5CFC8] hover:bg-[#0B342E]'}`}>
                {tab === 'all' ? `All ${counts[tab]}` : tab === 'reviewed' ? 'Reviewed' : 'Pending'}
              </button>
            ))}
          </div>

          <div className="max-h-[650px] space-y-1 overflow-y-auto p-2">
            {loading && !requests.length ? <p className="p-4 text-sm text-[#B5CFC8]">Loading history…</p> : visibleRequests.length === 0 ? <p className="p-4 text-sm text-[#B5CFC8]">No {filter === 'all' ? '' : `${filter} `}requests found.</p> : visibleRequests.map((request) => {
              const selected = request.id === selectedRequest?.id;
              return (
                <button key={request.id} type="button" onClick={() => { setSelectedId(request.id); setDetailsRequestOpen(false); setDetailsMessage(''); setError(''); }} aria-pressed={selected} className={`block w-full rounded-lg p-4 text-left transition ${selected ? 'bg-[#1D5045]' : 'bg-[#123F38] hover:bg-[#0B342E]'}`}>
                  <span className="block text-xs font-semibold text-[#A8E6D4]">Organisation registration</span>
                  <span className="mt-2 block font-medium text-white">{field(request.organisation_name)}</span>
                  <span className="mt-1 block text-sm text-[#B5CFC8]">{locationLabel(request)}</span>
                  <span className="mt-1 block text-sm text-[#B5CFC8]">{formatDateTime(request.created_at)} · Selected request</span>
                  <span className={`mt-3 block text-sm font-medium ${request.status === 'approved' ? 'text-[#A8E6D4]' : request.status === 'rejected' ? 'text-[#F6C98B]' : selected ? 'text-[#A8E6D4]' : 'text-[#B5CFC8]'}`}>
                    {selected && request.status === 'pending' ? 'Reviewing now' : decisionLabel(request.status)}
                  </span>
                </button>
              );
            })}
          </div>

          <footer className="border-t border-[#315C53] p-4 text-sm text-[#B5CFC8]">
            <p>{loading ? 'Loading requests…' : `Showing ${visibleRequests.length} of ${counts[filter]} ${counts[filter] === 1 ? 'request' : 'requests'}`}</p>
            {requestTotal > requests.length && (
              <button type="button" disabled={loadingMore} onClick={() => void loadOlderRequests()} className="mt-3 font-semibold text-[#A8E6D4] hover:underline disabled:opacity-60">
                {loadingMore ? 'Loading older requests…' : 'Load older requests →'}
              </button>
            )}
          </footer>
        </aside>
      </div>
      {rejectingRequest && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4" role="presentation">
          <form
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="reject-request-title"
            className="w-full max-w-lg space-y-4 rounded-xl border border-[#315C53] bg-[#123F38] p-6 text-white shadow-2xl"
            onSubmit={(event) => { event.preventDefault(); void review(rejectingRequest, 'rejected', rejectionReason); }}
          >
            <div>
              <h2 id="reject-request-title" className="text-xl font-medium">Reject this request?</h2>
              <p className="mt-2 text-sm text-[#B5CFC8]">The reason will be saved with the request and included in the email to {field(rejectingRequest.email)}.</p>
            </div>
            <label htmlFor="rejection-reason" className="block text-sm font-medium">Reason for rejection <span className="text-[#F6C98B]">(required)</span>
              <textarea id="rejection-reason" value={rejectionReason} onChange={(event) => setRejectionReason(event.target.value)} maxLength={4000} rows={5} required autoFocus className="mt-2 w-full rounded-lg border border-[#315C53] bg-[#0B342E] p-3 text-white placeholder:text-[#B5CFC8] focus:outline-none focus:ring-2 focus:ring-[#A8E6D4]" placeholder="Explain why the request is being rejected…" />
            </label>
            {error && <p role="alert" className="rounded-lg border border-[#F6C98B]/50 bg-[#50432D] p-3 text-sm text-[#F6C98B]">{error}</p>}
            <div className="flex justify-end gap-3">
              <button type="button" disabled={busyId === rejectingRequest.id} onClick={() => { setRejectingRequest(null); setRejectionReason(''); setError(''); }} className="min-h-10 rounded-lg border border-[#315C53] px-5 py-2 font-semibold text-[#B5CFC8] hover:bg-[#0B342E] disabled:opacity-60">Cancel</button>
              <button type="submit" disabled={busyId === rejectingRequest.id || !rejectionReason.trim()} className="min-h-10 rounded-lg border border-[#50432D] bg-[#50432D] px-5 py-2 font-semibold text-[#F6C98B] hover:bg-[#66553A] disabled:cursor-wait disabled:opacity-60">{busyId === rejectingRequest.id ? 'Rejecting…' : 'Reject and email applicant'}</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
