import { createContext, use, useCallback, useEffect, useState, type ReactNode } from 'react'
import type { Profile, Session } from '../shared/types.ts'
import { getSession } from './api.ts'
import { applyLook } from './storage.ts'

interface SessionState extends Session {
  /** False until the server has answered once. */
  loaded: boolean
  setUser: (user: Profile | null) => void
}

const empty: Session = { user: null, servers: [], loginEnabled: false, inviteUrl: null }
const SessionContext = createContext<SessionState>({ ...empty, loaded: false, setUser: () => {} })
export const useSession = () => use(SessionContext)

export function SessionProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  useEffect(() => {
    getSession().then(
      (next) => {
        // The account's look follows the person to every device.
        if (next.user) applyLook(next.user)
        setSession(next)
      },
      () => setSession(empty),
    )
  }, [])
  const setUser = useCallback((user: Profile | null) => setSession((now) => ({ ...(now ?? empty), user, ...(!user && { servers: [] }) })), [])
  return <SessionContext value={{ ...(session ?? empty), loaded: session !== null, setUser }}>{children}</SessionContext>
}
