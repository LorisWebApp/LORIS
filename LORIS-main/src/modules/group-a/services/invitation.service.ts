import { supabase } from './supabase'

/**
 * User-facing side of organisation invitations.
 *
 * All real checks (existence, expiry, revocation, usage limit, organisation, duplicates, atomic
 * membership + usage-count update) happen in the database functions
 * loris_validate_invitation / loris_accept_invitation. The frontend only displays their result.
 */

export type InvitationRole = 'admin' | 'end_user'

export type InvitationStatus =
  | 'ok'
  | 'invalid'
  | 'expired'
  | 'revoked'
  | 'exhausted'
  | 'organisation_invalid'

export interface InvitationPreview {
  valid: boolean
  status: InvitationStatus
  organisation?: { id: number; name: string }
  role?: InvitationRole
  expiresAt?: string | null
}

export type AcceptStatus =
  | 'accepted'
  | 'already_member'
  | 'suspended'
  | 'not_allowed'
  | 'unauthenticated'
  | 'no_profile'
  | Exclude<InvitationStatus, 'ok'>

export interface AcceptResult {
  ok: boolean
  status: AcceptStatus
  role?: InvitationRole
  organisationId?: number
  organisationName?: string
}

/** Accepts a bare code or a pasted invitation link and returns the normalised code. */
export function normaliseInvitationCode(raw: string): string {
  let value = (raw ?? '').trim()
  const fromPath = value.match(/\/join\/([^/?#\s]+)/i)
  if (fromPath) value = decodeURIComponent(fromPath[1])
  else {
    const fromQuery = value.match(/[?&]code=([^&#\s]+)/i)
    if (fromQuery) value = decodeURIComponent(fromQuery[1])
  }
  return value.replace(/\s+/g, '').toUpperCase().slice(0, 64)
}

const MESSAGES: Record<string, string> = {
  invalid: 'This invitation code is not valid. Please check it and try again.',
  expired: 'This invitation has expired. Ask the organisation for a new one.',
  revoked: 'This invitation has been revoked by the organisation.',
  exhausted: 'This invitation has reached its usage limit. Ask the organisation for a new one.',
  organisation_invalid: 'The organisation for this invitation is no longer available.',
  already_member: 'You are already a member of this organisation.',
  suspended: 'Your membership of this organisation is suspended. Please contact the organisation administrator.',
  not_allowed: 'Platform manager accounts cannot join organisations through invitations.',
  unauthenticated: 'Please log in to accept this invitation.',
  no_profile: 'Your LORIS profile could not be found. Please contact support.',
}

export function invitationMessage(status: string, organisationName?: string): string {
  if (status === 'accepted') return `You have joined ${organisationName || 'the organisation'}.`
  if (status === 'already_member' && organisationName) return `You are already a member of ${organisationName}.`
  return MESSAGES[status] ?? 'We could not process this invitation. Please try again.'
}

export async function validateInvitation(rawCode: string): Promise<InvitationPreview> {
  const code = normaliseInvitationCode(rawCode)
  if (!code) return { valid: false, status: 'invalid' }
  const { data, error } = await supabase.rpc('loris_validate_invitation', { p_code: code })
  if (error || !data) throw new Error('We could not check this invitation right now. Please try again.')
  return data as InvitationPreview
}

export async function acceptInvitation(rawCode: string): Promise<AcceptResult> {
  const code = normaliseInvitationCode(rawCode)
  const { data, error } = await supabase.rpc('loris_accept_invitation', { p_code: code })
  if (error || !data) throw new Error('We could not accept this invitation right now. Please try again.')
  return data as AcceptResult
}

/* ---- Keeping the invitation through registration, email verification and login ---- */

const PENDING_KEY = 'loris-pending-invitation'
const PENDING_TTL_MS = 7 * 24 * 60 * 60 * 1000

export interface PendingInvitation {
  code: string
  organisationName?: string
  savedAt: number
}

export function savePendingInvitation(code: string, organisationName?: string) {
  try {
    const value: PendingInvitation = { code: normaliseInvitationCode(code), organisationName, savedAt: Date.now() }
    localStorage.setItem(PENDING_KEY, JSON.stringify(value))
  } catch {
    /* storage unavailable: the person can still enter the code manually */
  }
}

export function readPendingInvitation(): PendingInvitation | null {
  try {
    const raw = localStorage.getItem(PENDING_KEY)
    if (!raw) return null
    const value = JSON.parse(raw) as PendingInvitation
    if (!value?.code || Date.now() - value.savedAt > PENDING_TTL_MS) {
      localStorage.removeItem(PENDING_KEY)
      return null
    }
    return value
  } catch {
    return null
  }
}

export function clearPendingInvitation() {
  try {
    localStorage.removeItem(PENDING_KEY)
  } catch {
    /* ignore */
  }
}

/** Where to send a freshly authenticated person so acceptance continues without re-entering the code. */
export function getPendingInvitationPath(): string | null {
  const pending = readPendingInvitation()
  return pending ? `/join/${encodeURIComponent(pending.code)}` : null
}
