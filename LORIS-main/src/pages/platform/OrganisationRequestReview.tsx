import { useCallback, useEffect, useMemo, useState, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp } from 'lucide-react';
import { Button, ConfirmationDialog, DataTable, EmptyState, Modal, Pagination, SearchBar, TabNavigation, type DataTableColumn } from '../../modules/group-b/shared';
import { PlatformHero, STATUS_TONE } from './PlatformHero';
import { decideOrganisationRequest, getPlatformDashboard, sendOrganisationDecisionEmail, sendOrganisationDetailsRequestEmail, type PlatformDashboardData } from '../../services/platform.service';

type RequestRow = PlatformDashboardData['requests'][number];
type HistoryFilter = 'pending' | 'reviewed' | 'all';
const HISTORY_LIMIT = 25;
const PAGE_SIZE = 10;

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

/** A pending request whose latest question to the applicant has not been answered yet. */
function awaitingDetails(request: RequestRow): boolean {
  return request.status === 'pending' && (request.followups ?? []).some((f) => !f.responded_at);
}

function statusLabel(request: RequestRow): string {
  if (request.status === 'approved') return 'Accepted';
  if (request.status === 'rejected') return 'Rejected';
  return awaitingDetails(request) ? 'Awaiting details' : 'Pending review';
}

function StatusPill({ request }: { request: RequestRow }) {
  const classes = awaitingDetails(request) ? 'bg-mint text-brand-text' : STATUS_TONE[request.status].badge;
  return <span className={`inline-block rounded-full px-3 py-1 text-sm font-semibold ${classes}`}>{statusLabel(request)}</span>;
}

function placeOf(request: RequestRow): string {
  return [request.city_town, request.country].filter(Boolean).join(', ');
}

/** White surface with a thin border, used for every block on these pages. */
function Panel({ children, className = '', ...rest }: { children: ReactNode; className?: string; 'aria-label'?: string }) {
  return <section className={`rounded-xl border border-line bg-white shadow-sm ${className}`} {...rest}>{children}</section>;
}

/** Soft rose button for "Reject request" so it reads as a decision without shouting. */
function RoseButton({ children, ...props }: ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      {...props}
      className="inline-flex h-10 items-center justify-center rounded-[4px] bg-rose-bg px-4 text-[16px] font-semibold leading-none text-rose-text transition-colors hover:bg-[#f9d3d3] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand disabled:pointer-events-none disabled:opacity-50"
    >
      {children}
    </button>
  );
}

function DetailField({ label, value }: { label: string; value: unknown }) {
  return (
    <div className="min-w-0 border-b border-line py-3">
      <dt className="text-sm text-muted">{label}</dt>
      <dd className="mt-0.5 break-words text-lg text-deep">{field(value)}</dd>
    </div>
  );
}

/** Side list of requests, with the one being reviewed marked. */
function RequestsAside({ requests, currentId, pendingTotal, onOpen, onViewAll }: {
  requests: RequestRow[];
  currentId: string | null;
  pendingTotal: number;
  onOpen: (id: string) => void;
  onViewAll: () => void;
}) {
  const [tab, setTab] = useState<'all' | 'pending'>('all');
  const shown = useMemo(() => {
    const list = requests.filter((r) => tab === 'all' || r.status === 'pending');
    // Open requests first, then newest.
    return [...list].sort((a, b) => Number(b.status === 'pending') - Number(a.status === 'pending') || String(b.created_at ?? '').localeCompare(String(a.created_at ?? ''))).slice(0, 6);
  }, [requests, tab]);

  return (
    <aside aria-label="Registration requests" className="rounded-xl border border-line bg-white p-5 shadow-sm">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-2xl font-semibold text-deep">Notifications</h2>
          <p className="mt-1 text-sm text-muted">Registration requests</p>
        </div>
        {pendingTotal > 0 && <span className="shrink-0 rounded-full bg-mint px-2.5 py-0.5 text-xs font-semibold text-ink">{pendingTotal} waiting</span>}
      </div>

      <TabNavigation
        className="mt-4"
        variant="pill"
        aria-label="Filter notifications"
        activeId={tab}
        onChange={(id) => setTab(id as 'all' | 'pending')}
        tabs={[{ id: 'all', label: 'All', count: requests.length }, { id: 'pending', label: 'Pending', count: requests.filter((r) => r.status === 'pending').length }]}
      />

      {shown.length === 0 ? <p className="mt-6 text-base text-muted">Nothing new here.</p> : (
        <ul className="mt-4 list-none space-y-2 p-0">
          {shown.map((r) => {
            const current = r.id === currentId;
            return (
              <li key={r.id} className={`rounded-md p-3 ${current ? 'bg-mint' : 'border border-transparent hover:bg-mint-soft'}`}>
                <p className="text-xs font-semibold text-muted">Organisation registration</p>
                <p className="text-base font-medium text-deep">{field(r.organisation_name)}</p>
                <p className="text-sm text-muted">{[r.type, placeOf(r)].filter(Boolean).join(' · ') || '—'}</p>
                <p className="text-sm text-muted">{formatDateTime(r.created_at)} · {statusLabel(r)}</p>
                {current
                  ? <p className="mt-1 text-sm font-semibold text-brand-text">Reviewing now</p>
                  : <Button variant="text" size="sm" className="-ml-3 mt-1" rightIcon={<ArrowRight size={14} aria-hidden />} onClick={() => onOpen(r.id)}>Review request</Button>}
              </li>
            );
          })}
        </ul>
      )}

      <div className="mt-4 border-t border-line pt-3">
        <Button variant="text" size="sm" className="-ml-3" onClick={onViewAll}>View all requests</Button>
      </div>
    </aside>
  );
}

export default function OrganisationRequestReview() {
  const [searchParams, setSearchParams] = useSearchParams();
  const requestId = searchParams.get('request');

  const [requests, setRequests] = useState<RequestRow[]>([]);
  const [requestTotal, setRequestTotal] = useState(0);
  const [pendingTotal, setPendingTotal] = useState(0);
  const [filter, setFilter] = useState<HistoryFilter>('pending');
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
  const [newestFirst, setNewestFirst] = useState(true);
  const [page, setPage] = useState(1);
  const [acceptingRequest, setAcceptingRequest] = useState<RequestRow | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await getPlatformDashboard();
      setRequests(data.requests);
      setRequestTotal(data.requestTotal);
      setPendingTotal(data.pendingTotal);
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

  const reviewedTotal = Math.max(0, requestTotal - pendingTotal);
  const counts: Record<HistoryFilter, number> = { pending: pendingTotal, reviewed: reviewedTotal, all: requestTotal };

  const visibleRequests = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = requests.filter((request) => {
      if (filter === 'pending' && request.status !== 'pending') return false;
      if (filter === 'reviewed' && request.status === 'pending') return false;
      return !q || [request.organisation_name, request.email, request.city_town, request.country, request.type].some((v) => String(v ?? '').toLowerCase().includes(q));
    });
    return [...list].sort((a, b) => {
      const order = String(a.created_at ?? '').localeCompare(String(b.created_at ?? ''));
      return newestFirst ? -order : order;
    });
  }, [filter, requests, search, newestFirst]);

  const pageRows = visibleRequests.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const selectedRequest = requestId ? requests.find((request) => request.id === requestId) ?? null : null;
  const busy = selectedRequest ? busyId === selectedRequest.id : false;

  function openRequest(id: string) {
    setError('');
    setNotice('');
    setDetailsRequestOpen(false);
    setDetailsMessage('');
    setSearchParams({ request: id });
    window.scrollTo({ top: 0 });
  }

  function backToInbox() {
    setError('');
    setDetailsRequestOpen(false);
    setDetailsMessage('');
    setSearchParams({});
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
      setNotice(`A request for more information was emailed to ${field(request.email)}. The request stays open until they reply.`);
      await load();
    } catch (sendError) {
      setError(`Could not send the email: ${sendError instanceof Error ? sendError.message : 'Please try again.'}`);
    } finally {
      setBusyId(null);
    }
  }

  const columns: DataTableColumn<RequestRow>[] = [
    { key: 'organisation', header: 'Organisation / email', cell: (r) => (<><p className="font-medium text-deep">{field(r.organisation_name)}</p><p className="text-sm text-muted">{field(r.email)}</p></>) },
    { key: 'type', header: 'Type', cell: (r) => field(r.type) },
    { key: 'country', header: 'Country', cell: (r) => field(r.country) },
    { key: 'province', header: 'Province / state', cell: (r) => field(r.province_state) },
    { key: 'city', header: 'City / town', cell: (r) => field(r.city_town) },
    { key: 'status', header: 'Status', cell: (r) => <StatusPill request={r} /> },
    { key: 'review', header: <span className="sr-only">Action</span>, align: 'right', cell: (r) => <Button variant="text" size="sm" aria-label={`Review ${field(r.organisation_name)}`} onClick={() => openRequest(r.id)}>Review →</Button> },
  ];

  const inDetail = requestId !== null;
  const errorBanner = error && !rejectingRequest && <div className="rounded-lg border border-rose-text/30 bg-rose-bg p-4 text-rose-text" role="alert">{error}</div>;
  const noticeBanner = notice && <div className="rounded-lg border border-brand/30 bg-badge/40 p-4 text-brand-text" role="status">{notice}</div>;

  return (
    <div className="min-h-screen bg-mint pb-16">
      <PlatformHero
        eyebrow="A space for curious minds"
        title={inDetail ? 'Review organisation' : 'Organisation requests'}
        description={inDetail ? 'Review the details before granting library access.' : 'Welcome new communities into the library.'}
      />

      <main className="mx-auto max-w-[1312px] space-y-6 px-4 py-8 sm:px-8">
        {!inDetail ? (
          <>
            {errorBanner}
            {noticeBanner}
            <Panel className="p-6">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <h2 className="text-2xl font-semibold text-deep">Registration inbox</h2>
                  <p className="mt-1 text-muted">Review submitted details and decide who joins your library.</p>
                </div>
                <SearchBar appearance="raised" placeholder="Search name or email…" value={search} onChange={(v) => { setSearch(v); setPage(1); }} className="w-full border border-line sm:w-72" />
              </div>

              <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
                <TabNavigation
                  aria-label="Filter requests by status"
                  variant="pill"
                  activeId={filter}
                  onChange={(id) => { setFilter(id as HistoryFilter); setPage(1); }}
                  tabs={[{ id: 'pending', label: 'Pending', count: counts.pending }, { id: 'reviewed', label: 'Reviewed', count: counts.reviewed }, { id: 'all', label: 'All', count: counts.all }]}
                />
                <Button variant="text" size="sm" onClick={() => { setNewestFirst((v) => !v); setPage(1); }} rightIcon={newestFirst ? <ArrowDown size={14} aria-hidden /> : <ArrowUp size={14} aria-hidden />}>
                  {newestFirst ? 'Newest first' : 'Oldest first'}
                </Button>
              </div>

              <div className="mt-4">
                {loading && !requests.length ? <p className="py-6 text-muted" role="status">Loading requests…</p> : (
                  <>
                    <DataTable
                      caption="Organisation registration requests"
                      columns={columns}
                      rows={pageRows}
                      getRowKey={(r) => r.id}
                      onRowClick={(r) => openRequest(r.id)}
                      emptyState={<EmptyState title={search ? 'No matching requests' : 'Nothing here yet'} description={search ? 'Try a different name or email.' : filter === 'all' ? 'There are no registration requests yet.' : `There are no ${filter} requests right now.`} />}
                    />
                    <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-sm text-muted">
                      <p>Showing {pageRows.length} of {visibleRequests.length} {filter === 'all' ? '' : `${filter} `}requests{requestTotal > requests.length ? ` (${requests.length} of ${requestTotal} loaded)` : ''}</p>
                      <Pagination page={page} totalItems={visibleRequests.length} pageSize={PAGE_SIZE} onPageChange={setPage} />
                    </div>
                    {requestTotal > requests.length && (
                      <Button variant="text" size="sm" className="mt-2" loading={loadingMore} onClick={() => void loadOlderRequests()}>Load older requests</Button>
                    )}
                  </>
                )}
              </div>
            </Panel>

            <div className="rounded-xl bg-badge/40 px-6 py-4 text-ink/80">
              <p className="font-medium text-deep">A thoughtful welcome</p>
              <p className="text-base">Open a request to verify contact and location details. Ask for more information if anything is missing.</p>
            </div>
          </>
        ) : (
          <div className="space-y-4">
            <Button variant="text" size="sm" className="-ml-3" leftIcon={<ArrowLeft size={14} aria-hidden />} onClick={backToInbox}>All registration requests</Button>

            <div className="grid items-start gap-6 lg:grid-cols-[1.9fr_1fr]">
              <div className="space-y-4">
                {errorBanner}
                {noticeBanner}

                {loading && !requests.length ? <Panel className="p-8"><p className="text-muted" role="status">Loading request…</p></Panel>
                  : !selectedRequest ? (
                    <Panel className="p-8">
                      <h2 className="text-2xl font-semibold text-deep">Request not found</h2>
                      <p className="mt-2 text-muted">{requestTotal > requests.length ? 'This request may be older than the ones loaded so far.' : 'It may have been removed, or the link is out of date.'}</p>
                      <div className="mt-4 flex flex-wrap gap-3">
                        {requestTotal > requests.length && <Button variant="secondary" loading={loadingMore} onClick={() => void loadOlderRequests()}>Load older requests</Button>}
                        <Button variant="outline" onClick={backToInbox}>Back to all requests</Button>
                      </div>
                    </Panel>
                  ) : (
                    <>
                      <Panel className="p-6">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <StatusPill request={selectedRequest} />
                          <p className="text-sm text-muted">Request #{selectedRequest.id.slice(0, 8)} · {formatDateTime(selectedRequest.created_at)}</p>
                        </div>
                        <h2 className="mt-4 text-[32px] font-medium leading-tight text-deep">{field(selectedRequest.organisation_name)}</h2>
                        <p className="text-base text-muted">Organisation registration</p>

                        <dl className="mt-6 grid gap-x-10 border-t border-line sm:grid-cols-2">
                          <DetailField label="Organisation name" value={selectedRequest.organisation_name} />
                          <DetailField label="Email address" value={selectedRequest.email} />
                          <DetailField label="Organisation type" value={selectedRequest.type} />
                          <DetailField label="Country" value={selectedRequest.country} />
                          <DetailField label="Province / state" value={selectedRequest.province_state} />
                          <DetailField label="City / town" value={selectedRequest.city_town} />
                          <DetailField label="Postal code" value={selectedRequest.postal_code} />
                          <DetailField label="Submitted by" value={selectedRequest.submitted_by_name} />
                        </dl>

                        {selectedRequest.status === 'pending' ? (
                          <div className="mt-6 border-t border-line pt-5">
                            <p className="mb-3 text-sm text-muted">Choose how to proceed</p>
                            <div className="flex flex-wrap gap-3">
                              <Button disabled={busy} onClick={() => setAcceptingRequest(selectedRequest)}>Accept request</Button>
                              <RoseButton disabled={busy} onClick={() => { setRejectingRequest(selectedRequest); setRejectionReason(''); setError(''); }}>Reject request</RoseButton>
                              <Button variant="secondary" disabled={busy} onClick={() => { setDetailsRequestOpen(true); setError(''); }}>Ask for details</Button>
                            </div>
                          </div>
                        ) : (
                          <div className="mt-6 space-y-2 border-t border-line pt-5" aria-live="polite">
                            <p className="text-base text-muted">This request has been {selectedRequest.status === 'approved' ? 'accepted' : 'rejected'}. No further action is needed.</p>
                            <p className="text-sm text-muted">Reviewed {formatDateTime(selectedRequest.reviewed_at)}</p>
                            {selectedRequest.review_notes && (
                              <p className="rounded-md bg-mint-soft p-3 text-base text-ink/80"><span className="font-semibold text-deep">{selectedRequest.status === 'rejected' ? 'Reason for rejection: ' : 'Review notes: '}</span><span className="whitespace-pre-wrap">{selectedRequest.review_notes}</span></p>
                            )}
                          </div>
                        )}
                      </Panel>

                      {(selectedRequest.followups?.length ?? 0) > 0 && (
                        <Panel className="p-6" aria-label="Applicant follow-up">
                          <h3 className="text-xl font-semibold text-deep">Additional information history</h3>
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
                        </Panel>
                      )}

                      <div className="rounded-xl bg-badge/40 px-6 py-4 text-ink/80">
                        <p className="font-medium text-deep">Keep the organisation informed</p>
                        <p className="text-base">Your decision is emailed to {field(selectedRequest.email)}. Asking for details keeps the request open.</p>
                      </div>
                    </>
                  )}
              </div>

              <RequestsAside requests={requests} currentId={requestId} pendingTotal={pendingTotal} onOpen={openRequest} onViewAll={backToInbox} />
            </div>
          </div>
        )}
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
        open={detailsRequestOpen && !!selectedRequest}
        onClose={() => { if (!busy) { setDetailsRequestOpen(false); setDetailsMessage(''); setError(''); } }}
        dismissible={!busy}
        title="Ask for details"
        description={`Your message is emailed to ${field(selectedRequest?.email)}. The request stays open.`}
        actions={selectedRequest && (
          <>
            <Button variant="text" disabled={busy} onClick={() => { setDetailsRequestOpen(false); setDetailsMessage(''); setError(''); }}>Cancel</Button>
            <Button loading={busy} disabled={!detailsMessage.trim()} onClick={() => void requestMoreDetails(selectedRequest)}>Send message</Button>
          </>
        )}
      >
        <label htmlFor="details-request-message" className="block text-sm font-medium text-deep">What do you need to know?
          <textarea id="details-request-message" value={detailsMessage} onChange={(event) => setDetailsMessage(event.target.value)} maxLength={3000} rows={5} autoFocus className="mt-2 w-full rounded-lg border border-line bg-white p-3 text-deep placeholder:text-muted focus:outline-none focus-visible:ring-2 focus-visible:ring-brand" />
        </label>
        <p className="mt-1 text-right text-xs text-muted">{detailsMessage.length}/3000</p>
        {error && detailsRequestOpen && <p role="alert" className="mt-2 rounded-lg border border-rose-text/30 bg-rose-bg p-3 text-sm text-rose-text">{error}</p>}
      </Modal>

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
          <textarea id="rejection-reason" value={rejectionReason} onChange={(event) => setRejectionReason(event.target.value)} maxLength={4000} rows={5} required autoFocus className="mt-2 w-full rounded-lg border border-line bg-white p-3 text-deep placeholder:text-muted focus:outline-none focus-visible:ring-2 focus-visible:ring-brand" />
        </label>
        {error && <p role="alert" className="mt-3 rounded-lg border border-rose-text/30 bg-rose-bg p-3 text-sm text-rose-text">{error}</p>}
      </Modal>
    </div>
  );
}
