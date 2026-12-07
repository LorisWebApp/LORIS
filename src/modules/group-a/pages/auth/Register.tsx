import { useEffect, useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'

import AuthLayout from '../../components/layouts/AuthLayout'
import Logo from '../../components/common/Logo'
import Input from '../../components/common/Input'

import { Button } from '../../components/shared/buttons/Button'
import { Alert } from '../../components/shared/feedback/Alert'

import { supabase } from '../../services/supabase'
import {
import { friendlyPasswordError } from '../../utils/passwordMessage'
  invitationMessage,
  normaliseInvitationCode,
  readPendingInvitation,
  savePendingInvitation,
  validateInvitation,
} from '../../services/invitation.service'

function Register() {
  const [fullName, setFullName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [loading, setLoading] = useState(false)
  const [errorMessage, setErrorMessage] = useState('')
  const [successMessage, setSuccessMessage] = useState('')

  // Required invitation code: typed in by hand, or carried over from an invitation link.
  const [searchParams] = useSearchParams()
  const [invitationCode, setInvitationCode] = useState(
    () => normaliseInvitationCode(searchParams.get('code') ?? '') || readPendingInvitation()?.code || ''
  )
  const [invitationOrg, setInvitationOrg] = useState('')
  const [invitationError, setInvitationError] = useState('')
  const [checkingCode, setCheckingCode] = useState(false)

  /** Returns true when the code is valid (an empty field passes here; submit rejects it separately); shows the organisation or the reason otherwise. */
  const checkInvitation = async (value: string): Promise<boolean> => {
    const code = normaliseInvitationCode(value)
    setInvitationOrg('')
    setInvitationError('')
    if (!code) return true
    setCheckingCode(true)
    try {
      const preview = await validateInvitation(code)
      if (!preview.valid) {
        setInvitationError(invitationMessage(preview.status))
        return false
      }
      setInvitationOrg(preview.organisation?.name ?? '')
      return true
    } catch (error) {
      setInvitationError(error instanceof Error ? error.message : 'We could not check this invitation code.')
      return false
    } finally {
      setCheckingCode(false)
    }
  }

  useEffect(() => {
    if (invitationCode) void checkInvitation(invitationCode)
    // Only the code that arrived with the page is checked automatically.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()

    setErrorMessage('')
    setSuccessMessage('')

    if (!normaliseInvitationCode(invitationCode)) {
      setInvitationError('An invitation code is required to create an account.')
      setErrorMessage('Please enter the invitation code you received from your organisation.')
      return
    }

    if (password !== confirmPassword) {
      setErrorMessage('Your passwords do not match.')
      return
    }

    if (password.length < 8) {
      setErrorMessage('Your password must contain at least 8 characters.')
      return
    }

    setLoading(true)

    try {
      // The invitation code is required and must be usable.
      const code = normaliseInvitationCode(invitationCode)
      if (!(await checkInvitation(code))) {
        setErrorMessage('Please enter a valid invitation code to continue.')
        return
      }

      const { data, error } = await supabase.auth.signUp({
        email: email.trim(),
        password,
        options: {
          emailRedirectTo: `${window.location.origin}/personal/login`,
          data: {
            full_name: fullName,
          },
        },
      })

      if (error) {
        throw error
      }

      // With email confirmation on, Supabase returns an obfuscated user with no
      // identities when the address is already registered.
      if (data.user && data.user.identities && data.user.identities.length === 0) {
        throw new Error('An account with this email already exists. Please log in or reset your password.')
      }

      // Keep the invitation until it is accepted: login / the join page pick it up from here.
      savePendingInvitation(code)

      if (data.user && !data.session) {
        setSuccessMessage(
          'Registration successful! Please check your email to verify your account, then log in to join your organisation.'
        )
      } else {
        setSuccessMessage(
          'Registration successful! Your account has been created.'
        )
      }

      setFullName('')
      setEmail('')
      setPassword('')
      setConfirmPassword('')
    } catch (error) {
      if (error instanceof Error) {
        setErrorMessage(friendlyPasswordError(error.message))
      } else {
        setErrorMessage('Registration failed. Please try again.')
      }
    } finally {
      setLoading(false)
    }
  }

  return (
    <AuthLayout>
      <Logo />

      <div className="mb-8 text-center">
        <h2 className="text-3xl font-semibold text-deep">
          Create Your Account
        </h2>

        <p className="mt-2 text-base text-muted">
          Join LORIS to discover materials, save favourites and build your own library.
        </p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-1">
        <Input
          label="Full Name"
          type="text"
          placeholder="Enter your full name"
          name="fullName"
          value={fullName}
          onChange={(e) => setFullName(e.target.value)}
        />

        <Input
          label="Email Address"
          type="email"
          placeholder="Enter your email address"
          name="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />

        <Input
          label="Password"
          type="password"
          placeholder="Create a password"
          name="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />

        <Input
          label="Confirm Password"
          type="password"
          placeholder="Confirm your password"
          name="confirmPassword"
          value={confirmPassword}
          onChange={(e) => setConfirmPassword(e.target.value)}
        />

        <div className="mb-5">
          <label htmlFor="invitationCode" className="mb-2 block text-base font-medium text-deep">
            Invitation code <span className="text-rose-700" aria-hidden="true">*</span>
          </label>
          <div className="flex gap-2">
            <input
              id="invitationCode"
              name="invitationCode"
              required
              aria-required="true"
              type="text"
              autoComplete="off"
              spellCheck={false}
              placeholder="LORIS-XXXX-XXXX-XXXX"
              value={invitationCode}
              onChange={(e) => {
                setInvitationCode(e.target.value.toUpperCase())
                setInvitationOrg('')
                setInvitationError('')
              }}
              onBlur={() => void checkInvitation(invitationCode)}
              className="min-w-0 flex-1 rounded-md border border-line bg-mint-soft px-4 py-3 font-mono text-base text-deep placeholder:text-muted outline-none transition focus:border-brand focus:ring-2 focus:ring-brand/15"
            />
            <Button
              type="button"
              variant="outline"
              loading={checkingCode}
              disabled={!invitationCode.trim()}
              onClick={() => void checkInvitation(invitationCode)}
            >
              Check
            </Button>
          </div>
          {invitationOrg && (
            <p className="mt-2 text-sm text-brand-text" role="status">
              You will be asked to join {invitationOrg} once your account is ready.
            </p>
          )}
          {invitationError && (
            <p className="mt-2 text-sm text-rose-text" role="alert">{invitationError}</p>
          )}
        </div>

        {errorMessage && (
          <div className="mb-4">
            <Alert severity="error">
              {errorMessage}
            </Alert>
          </div>
        )}

        {successMessage && (
          <div className="mb-4">
            <Alert severity="success">
              {successMessage}
            </Alert>
          </div>
        )}

        <Button
          type="submit"
          variant="primary"
          size="lg"
          fullWidth
          loading={loading}
        >
          Register
        </Button>
      </form>

      <p className="mt-7 text-center text-base text-muted">
        Already have an account?{' '}
        <Link
          to="/login"
          className="font-semibold text-brand-text hover:underline"
        >
          Login
        </Link>
      </p>

      <p className="mt-3 text-center text-sm text-muted">
        Setting up a library for an organisation?{' '}
        <Link to="/organisation-registration" className="font-semibold text-brand-text hover:underline">
          Apply for an organisation account
        </Link>
      </p>
    </AuthLayout>
  )
}

export default Register