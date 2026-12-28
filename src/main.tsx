import '@fontsource-variable/schibsted-grotesk/wght.css'
import './styles.css'
import { StrictMode, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { CreatePage } from './CreatePage.tsx'
import { EventsPage } from './EventsPage.tsx'
import { GuestPage } from './GuestPage.tsx'
import { OrganizerPage } from './OrganizerPage.tsx'
import { SessionProvider } from './session.tsx'
import { SettingsPage } from './SettingsPage.tsx'
import { applyLook, returnPath, savedLook } from './storage.ts'
import { LoginButton, Notice } from './ui.tsx'

const LOGIN_PROBLEMS: Record<string, string> = {
  off: 'Discord login isn’t set up on this site.',
  cancelled: 'You closed the Discord page before finishing.',
  expired: 'That login took too long or started in another tab.',
  failed: 'Discord didn’t confirm the login.',
}

function LoggedIn() {
  const error = new URLSearchParams(location.search).get('error')
  useEffect(() => {
    if (!error) location.replace(returnPath())
  }, [error])
  if (!error) return null
  return <Notice title="Login didn’t finish" action={error === 'off' ? undefined : <LoginButton />}>{LOGIN_PROBLEMS[error] ?? LOGIN_PROBLEMS.failed}</Notice>
}

function App() {
  const [, rerender] = useState(0)
  useEffect(() => {
    const update = () => rerender((n) => n + 1)
    addEventListener('popstate', update)
    return () => removeEventListener('popstate', update)
  }, [])

  const { pathname, hash } = location
  if (pathname === '/') return <CreatePage />
  if (pathname === '/events') return <EventsPage />
  if (pathname === '/settings') return <SettingsPage />
  if (pathname === '/logged-in') return <LoggedIn />
  const [, id, organizer] = /^\/e\/([\w-]+)(\/organizer)?\/?$/.exec(pathname) ?? []
  if (!id) return <Notice title="Page not found">Check the link, or start a new event.</Notice>
  // The organizer key lives in the hash, which browsers never send to the server or in referrers.
  return organizer
    ? <OrganizerPage key={id + hash} id={id} organizerKey={hash.slice(1)} />
    : <GuestPage key={id} id={id} />
}

applyLook(savedLook())

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <SessionProvider><App /></SessionProvider>
  </StrictMode>,
)
