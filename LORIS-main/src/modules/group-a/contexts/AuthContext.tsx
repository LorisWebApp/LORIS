
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react'

import {
  getCurrentSession,
  logoutUser,
  type AuthUser,
} from '../services/auth.service'

import {
  getHomePath,
  isOrgAdmin as computeIsOrgAdmin,
  isPlatformManager as computeIsPlatformManager,
  type Membership,
  type Profile,
  type RoleState,
} from './roles'

interface AuthContextType {
  user: AuthUser | null
  session: null
  profile: Profile | null
  memberships: Membership[]
  loading: boolean
  isPlatformManager: boolean
  isOrgAdmin: boolean
  homePath: string
  refreshRoles: () => Promise<RoleState>
  signOut: () => Promise<void>
}

const EMPTY: RoleState = { profile: null, memberships: [] }
const OFFLINE_AUTH_CACHE_KEY = 'loris:hybrid-offline-auth'

interface CachedOfflineAuth {
  user: AuthUser
  roles: RoleState
}

function readOfflineAuth(): CachedOfflineAuth | null {
  try {
    const value = localStorage.getItem(OFFLINE_AUTH_CACHE_KEY)
    if (!value) return null
    const cached = JSON.parse(value) as CachedOfflineAuth
    return cached.user?.id && cached.roles?.profile ? cached : null
  } catch {
    return null
  }
}

function writeOfflineAuth(user: AuthUser, roles: RoleState): void {
  try {
    if (roles.profile) localStorage.setItem(OFFLINE_AUTH_CACHE_KEY, JSON.stringify({ user, roles }))
  } catch {
    // Offline identity is a convenience for downloaded material, not an authorization source.
  }
}

function isNetworkFailure(error: unknown): boolean {
  return !navigator.onLine || error instanceof TypeError || /failed to fetch|networkerror|network request failed|load failed/i.test(error instanceof Error ? error.message : '')
}

const AuthContext = createContext<AuthContextType | undefined>(undefined)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null)
  const [roles, setRoles] = useState<RoleState>(EMPTY)
  const [loading, setLoading] = useState(true)
  const requestId = useRef(0)

  const refreshRoles = useCallback(async (): Promise<RoleState> => {
    const id = ++requestId.current
    let result: Awaited<ReturnType<typeof getCurrentSession>>
    try {
      result = await getCurrentSession()
    } catch (error) {
      // Preserve access to already-downloaded material while offline. Server actions still
      // require the real HttpOnly session and are never authorized from this local cache.
      const cached = isNetworkFailure(error) ? readOfflineAuth() : null
      if (cached) {
        if (id === requestId.current) {
          setUser(cached.user)
          setRoles(cached.roles)
        }
        return cached.roles
      }
      throw error
    }

    if (result.roles.blocked) {
      await logoutUser()

      if (id === requestId.current) {
        setUser(null)
        setRoles(EMPTY)
        try { localStorage.removeItem(OFFLINE_AUTH_CACHE_KEY) } catch { /* ignore unavailable storage */ }
      }

      return result.roles
    }

    if (id === requestId.current) {
      setUser(result.user)
      setRoles(result.roles)
      writeOfflineAuth(result.user, result.roles)
    }

    return result.roles
  }, [])

  useEffect(() => {
    let mounted = true

    void refreshRoles()
      .catch(() => {
        if (mounted) {
          setUser(null)
          setRoles(EMPTY)
        }
      })
      .finally(() => {
        if (mounted) setLoading(false)
      })

    const onOnline = () => {
      void refreshRoles().catch(() => {
        if (mounted) {
          setUser(null)
          setRoles(EMPTY)
        }
      })
    }
    window.addEventListener('online', onOnline)

    return () => {
      mounted = false
      window.removeEventListener('online', onOnline)
    }
  }, [refreshRoles])

  const signOut = useCallback(async () => {
    await logoutUser()
    requestId.current++
    setUser(null)
    setRoles(EMPTY)
    try { localStorage.removeItem(OFFLINE_AUTH_CACHE_KEY) } catch { /* ignore unavailable storage */ }
  }, [])

  return (
    <AuthContext.Provider
      value={{
        user,
        session: null,
        profile: roles.profile,
        memberships: roles.memberships,
        loading,
        isPlatformManager: computeIsPlatformManager(roles),
        isOrgAdmin: computeIsOrgAdmin(roles),
        homePath: getHomePath(roles),
        refreshRoles,
        signOut,
      }}
    >
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  const context = useContext(AuthContext)

  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider')
  }

  return context
}
