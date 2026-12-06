import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'

import AuthLayout from '../../components/layouts/AuthLayout'
import Logo from '../../components/common/Logo'
import Input from '../../components/common/Input'

import { Button } from '../../components/shared/buttons/Button'
import { Alert } from '../../components/shared/feedback/Alert'

import { loginUser } from '../../services/auth.service'
import { useAuth } from '../../contexts/AuthContext'
import { getHomePath } from '../../contexts/roles'
import { getPendingInvitationPath, readPendingInvitation } from '../../services/invitation.service'

/**
 * One login form for every account. The role is not chosen here: after sign-in the backend data
 * (Profiles.platform_role and active Memberships) decides the area the user lands in:
 * /platform for platform managers, /manage for organisation administrators, /dashboard for everyone else.
 */
function Login() {
  const navigate = useNavigate()
  const { refreshRoles } = useAuth()

  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [loading, setLoading] = useState(false)
  const [errorMessage, setErrorMessage] = useState('')
  const [successMessage, setSuccessMessage] = useState('')
  const pendingInvitation = readPendingInvitation()

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()

    setErrorMessage('')
    setSuccessMessage('')
    setLoading(true)

    try {
      await loginUser(email.trim(), password)

      // Resolve Profiles.platform_role + active Memberships BEFORE navigating.
      const roles = await refreshRoles()

      // Organisation applicant still awaiting approval (AuthContext has already signed them out).
      if (roles.blocked) throw new Error(roles.blocked)

      if (!roles.profile) {
        throw new Error(
          'You are signed in, but your LORIS profile could not be loaded. Please contact support.'
        )
      }

      setSuccessMessage('Login successful!')
      // A pending invitation continues straight to its join page (no need to enter the code again).
      navigate(getPendingInvitationPath() ?? getHomePath(roles), { replace: true })
      return
    } catch (error) {
      if (error instanceof Error) {
        setErrorMessage(
          /email not confirmed/i.test(error.message)
            ? 'Your email address has not been verified yet. Please open the confirmation email we sent you, then log in.'
            : error.message
        )
      } else {
        setErrorMessage('Something went wrong. Please try again.')
      }

      setLoading(false)
    }
  }

  return (
    <AuthLayout>
      <Logo />

      <div className="mb-8 text-center">
        <h2 className="text-3xl font-semibold text-deep">Welcome Back!</h2>

        <p className="mt-2 text-base text-muted">Log in to your LORIS account.</p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-5">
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
          placeholder="Enter your password"
          name="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />

        <div className="flex justify-end">
          <Link
            to="/forgot-password"
            className="text-sm font-medium text-brand-text hover:underline"
          >
            Forgot Password?
          </Link>
        </div>

        {pendingInvitation && (
          <Alert severity="info">
            {pendingInvitation.organisationName
              ? `After you log in you can join ${pendingInvitation.organisationName}.`
              : 'After you log in you can accept your organisation invitation.'}
          </Alert>
        )}

        {errorMessage && <Alert severity="error">{errorMessage}</Alert>}

        {successMessage && <Alert severity="success">{successMessage}</Alert>}

        <Button
          type="submit"
          variant="primary"
          size="lg"
          fullWidth
          loading={loading}
          disabled={loading || !!successMessage}
        >
          {successMessage ? 'Login Successful' : 'Login'}
        </Button>
      </form>

      <p className="mt-7 text-center text-base text-muted">
        Don't have an account?{' '}
        <Link to="/register" className="font-semibold text-brand-text hover:underline">
          Register
        </Link>
      </p>
    </AuthLayout>
  )
}

export default Login
