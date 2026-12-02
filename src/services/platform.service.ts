import { supabase } from './supabase';
import { toHttps } from '../lib/secureUrl';

// VITE_API_BASE_URL is the server origin; every Express route lives under /api.
const rawBase = toHttps(((import.meta.env.VITE_API_BASE_URL as string | undefined) ?? '').trim().replace(/\/+$/, ''));
const API_BASE = !rawBase ? '/api' : /\/api$/.test(rawBase) ? rawBase : `${rawBase}/api`;

export interface PlatformDashboardData {
  organisations: Array<Record<string, unknown> & { id: number }>;
  organisationTotal: number;
  requests: Array<Record<string, unknown> & {
    id: string;
    status: 'pending' | 'approved' | 'rejected';
    organisation_name?: string;
    email?: string;
    type?: string;
    country?: string;
    province_state?: string;
    city_town?: string;
    postal_code?: number | string | null;
    submitted_by?: string;
    submitted_by_name?: string | null;
    review_notes?: string | null;
    created_at?: string | null;
    reviewed_at?: string | null;
    followups?: Array<{
      id: string;
      question: string;
      response: string | null;
      asked_at: string;
      responded_at: string | null;
    }>;
  }>;
  requestTotal: number;
  pendingTotal: number;
}

async function accessToken(forceRefresh = false): Promise<string | null> {
  if (forceRefresh) {
    const { data } = await supabase.auth.refreshSession();
    return data.session?.access_token ?? null;
  }
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token ?? null;
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  // The Express API authenticates with a Supabase Bearer token, not cookies, so
  // no credentials mode is used ('include' would require
  // Access-Control-Allow-Credentials, which this server does not send).
  const send = async (token: string | null) => {
    const headers = new Headers(init.headers);
    headers.set('Accept', 'application/json');
    if (init.body !== undefined) headers.set('Content-Type', 'application/json');
    if (token) headers.set('Authorization', `Bearer ${token}`);
    return fetch(`${API_BASE}${path}`, { ...init, headers });
  };

  let response = await send(await accessToken());
  // An expired access token is the usual cause of a 401: refresh once and retry.
  if (response.status === 401) response = await send(await accessToken(true));

  const payload = await response.json().catch(() => ({})) as { error?: string; reason?: string };
  if (!response.ok) {
    throw new Error(payload.error || payload.reason || `Platform request failed (${response.status}).`);
  }
  return payload as T;
}

export function getPlatformDashboard(requestsOffset = 0): Promise<PlatformDashboardData> {
  const query = requestsOffset > 0 ? `?requestsOffset=${encodeURIComponent(requestsOffset)}` : '';
  return request<PlatformDashboardData>(`/platform/dashboard${query}`);
}

export async function decideOrganisationRequest(
  requestId: string,
  decision: 'approved' | 'rejected',
  notes: string | null = null,
): Promise<{ organisationId: number | null }> {
  const { data, error } = await supabase.rpc('loris_review_organisation_request', {
    p_request_id: requestId,
    p_decision: decision,
    p_notes: notes,
  });
  if (error) throw new Error(error.message);
  return { organisationId: typeof data === 'number' ? data : null };
}

export function sendOrganisationDecisionEmail(
  requestId: string,
): Promise<{ sent: boolean; reason?: string }> {
  return request('/notifications/organisation-decision', {
    method: 'POST',
    body: JSON.stringify({ requestId }),
  });
}

export function sendOrganisationDetailsRequestEmail(
  requestId: string,
  message: string,
): Promise<{ sent: boolean; reason?: string }> {
  return request('/notifications/organisation-details-request', {
    method: 'POST',
    body: JSON.stringify({ requestId, message }),
  });
}

export function getOrganisationRequestFollowup(token: string): Promise<{ question: string }> {
  return request(`/organisation-request-followup?token=${encodeURIComponent(token)}`);
}

export function submitOrganisationRequestResponse(token: string, response: string): Promise<{ submitted: boolean }> {
  return request('/organisation-request-followup', {
    method: 'POST',
    body: JSON.stringify({ token, response }),
  });
}
