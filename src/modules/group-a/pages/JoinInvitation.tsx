import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'

import AuthLayout from '../components/layouts/AuthLayout'
import Logo from '../components/common/Logo'
import { Button } from '../components/shared/buttons/Button'
import { Alert } from '../components/shared/feedback/Alert'

import { useAuth } from '../contexts/AuthContext'
import { getHomePath } from '../contexts/roles'
import {
  acceptInvitation,
  clearPendingInvitation,
  invitationMessage,
  normaliseInvitationCode,
  savePendingInvitation,
  validateInvitation,
  type AcceptResult,
  type InvitationPreview,
} from '../services/invitation.service'

/**
 * Landing page for invitation links (/join/:code).
 * Opening the link only shows the invitation. Membership is created when a signed-in person
 * presses "Join"; people who are not signed in are sent to register or log in first, and the
 * invitation is kept so they come straight back here without re-entering the code.
 */
export default function JoinInvitation() {
  const { code: rawCode = '' } = useParams()
  const code = normaliseInvitationCode(rawCode)
  const navigate = useNavigate()
  const { user, profile, loading: authLoading, refreshRoles } = useAuth()

  const [preview, setPreview] = useState<InvitationPreview | null>(null)
  const [checking, setChecking] = useState(true)
  const [checkError, setCheckError] = useState('')
  const [accepting, setAccepting] = useState(false)
  const [acceptError, setAcceptError] = useState('')
  const [result, setResult] = useState<AcceptResult | null>(null)

  useEffect(() => {
    let cancelled = false
    setChecking(true)
    setCheckError('')
    setResult(null)
    setAcceptError('')
    validateInvitation(code)
      .then((data) => {
        if (cancelled) return
        setPreview(data)
        // Keep a usable invitation through registration, email verification and login.
        if (data.valid) savePendingInvitation(code, data.organisation?.name)
        else clearPendingInvitation()
      })
      .catch((error) => {
        if (!cancelled) setCheckError(error instanceof Error ? error.message : 'We could not check this invitation.')
      })
      .finally(() => {
        if (!cancelled) setChecking(false)
      })
    return () => {
      cancelled = true
    }
  }, [code])

  async function handleAccept() {
    setAccepting(true)
    setAcceptError('')
    try {
      const outcome = await acceptInvitation(code)
      setResult(outcome)
      if (outcome.ok || outcome.status === 'already_member') clearPendingInvitation()
      if (outcome.ok) await refreshRoles()
    } catch (error) {
      setAcceptError(error instanceof Error ? error.message : 'We could not accept this invitation.')
    } finally {
      setAccepting(false)
    }
  }

  async function handleContinue() {
    const roles = await refreshRoles()
    navigate(getHomePath(roles), { replace: true })
  }

  const organisationName = preview?.organisation?.name ?? result?.organisationName
  const roleText = preview?.role === 'admin' ? 'an organisation administrator' : 'a member'

  let body
  if (checking || authLoading) {
    body = <p className="text-center text-base text-muted" role="status">Checking your invitation…</p>
  } else if (checkError) {
    body = <Alert severity="error">{checkError}</Alert>
  } else if (result?.ok) {
    body = (
      <div className="space-y-5">
        <Alert severity="success" title="Invitation accepted">
          {invitationMessage('accepted', organisationName)}
        </Alert>
        <Button variant="primary" size="lg" fullWidth onClick={() => void handleContinue()}>
          Continue to LORIS
        </Button>
      </div>
    )
  } else if (result?.status === 'already_member') {
    body = (
      <div className="space-y-5">
        <Alert severity="info">{invitationMessage('already_member', organisationName)}</Alert>
        <Button variant="primary" size="lg" fullWidth onClick={() => void handleContinue()}>
          Continue to LORIS
        </Button>
      </div>
    )
  } else if (result && !result.ok) {
    body = <Alert severity="error">{invitationMessage(result.status, organisationName)}</Alert>
  } else if (!preview?.valid) {
    body = <Alert severity="error" title="Invitation unavailable">{invitationMessage(preview?.status ?? 'invalid')}</Alert>
  } else {
    body = (
      <div className="space-y-6">
        <div className="rounded-md border border-line bg-mint-soft p-5 text-center">
          <p className="text-sm uppercase tracking-[0.14em] text-muted">You have been invited to join</p>
          <p className="mt-2 text-2xl font-semibold text-deep">{organisationName}</p>
          <p className="mt-2 text-sm text-muted">You will join as {roleText}.</p>
        </div>

        {acceptError && <Alert severity="error">{acceptError}</Alert>}

        {user && profile ? (
          <Button variant="primary" size="lg" fullWidth loading={accepting} onClick={() => void handleAccept()}>
            Join {organisationName}
          </Button>
        ) : (
          <div className="space-y-3">
            <p className="text-center text-sm text-muted">
              Create an account or log in to accept this invitation. We will bring you straight back here.
            </p>
            <Link
              to="/register"
              className="block rounded-md bg-deep px-4 py-3 text-center text-base font-semibold text-white hover:bg-ink"
            >
              Create an account
            </Link>
            <Link
              to="/login"
              className="block rounded-md border border-ink/30 px-4 py-3 text-center text-base font-semibold text-deep hover:bg-mint/50"
            >
              I already have an account
            </Link>
          </div>
        )}
      </div>
    )
  }

  return (
    <AuthLayout>
      <Logo />
      <h2 className="mb-6 text-center text-3xl font-semibold text-deep">Organisation invitation</h2>
      {body}
    </AuthLayout>
  )
}
