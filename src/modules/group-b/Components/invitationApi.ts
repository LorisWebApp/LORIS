import { getUploadApiBaseUrl, getUploadAuthContext } from '../services/uploadAuth';

export type OrgRole = 'admin' | 'end_user';
export type InvitationStatus = 'active' | 'expired' | 'exhausted' | 'revoked';
export type InvitationFilter = 'all' | InvitationStatus;

export interface Invitation {
  id: string;
  code: string;
  organisationId: number;
  role: OrgRole | null;
  createdAt: string | null;
  expiresAt: string | null;
  maxUses: number | null;
  usesCount: number;
  revokedAt: string | null;
  status: InvitationStatus;
}

export interface InvitationList {
  items: Invitation[];
  total: number;
  counts: Record<InvitationFilter, number>;
}

export interface ExistingUser { id: string; fullName: string; email: string }

/** Call the organisation-admin API. The server re-checks that the caller administers `orgId`. */
export async function orgApi<T>(orgId: number, path: string, init: RequestInit = {}): Promise<T> {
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

export const roleLabel = (role: OrgRole | null | undefined) => (role === 'admin' ? 'Organisation admin' : 'Member');

/** Link people open to join: /join/<code>. Opening it never grants membership by itself. */
export const invitationLink = (code: string) => `${window.location.origin}/join/${encodeURIComponent(code)}`;

export function shareMessage(organisationName: string, link: string) {
  return `Hello! You have been invited to join ${organisationName} on LORIS. Use the link below to register or log in and become a member.\n\n${link}`;
}

export interface ShareTarget { id: string; label: string; href?: (message: string, link: string, subject: string) => string; note?: string }

/** Platforms offered in the Share dialog. Instagram has no web share link, so it copies the message first. */
export const SHARE_TARGETS: ShareTarget[] = [
  { id: 'whatsapp', label: 'WhatsApp', href: (m) => `https://wa.me/?text=${encodeURIComponent(m)}` },
  { id: 'facebook', label: 'Facebook', href: (m, l) => `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(l)}&quote=${encodeURIComponent(m.split('\n\n')[0])}` },
  { id: 'telegram', label: 'Telegram', href: (m, l) => `https://t.me/share/url?url=${encodeURIComponent(l)}&text=${encodeURIComponent(m.split('\n\n')[0])}` },
  { id: 'x', label: 'X (Twitter)', href: (m) => `https://twitter.com/intent/tweet?text=${encodeURIComponent(m)}` },
  { id: 'email', label: 'Email', href: (m, _l, s) => `mailto:?subject=${encodeURIComponent(s)}&body=${encodeURIComponent(m)}` },
  { id: 'sms', label: 'Text message', href: (m) => `sms:?&body=${encodeURIComponent(m)}` },
  { id: 'instagram', label: 'Instagram', note: 'Copies the message, then opens Instagram' },
];

export async function copyText(value: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(value);
    return true;
  } catch {
    return false;
  }
}

export const formatDate = (value: string | null | undefined) => (value ? new Date(value).toLocaleDateString(undefined, { dateStyle: 'medium' }) : '—');
