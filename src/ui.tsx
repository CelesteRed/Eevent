import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useSession } from './session.tsx'
import { logIn } from './storage.ts'

export function navigate(path: string) {
  history.pushState(null, '', path)
  dispatchEvent(new PopStateEvent('popstate'))
  scrollTo(0, 0)
}

export function Page({ title, children }: { title: string; children: ReactNode }) {
  useEffect(() => {
    document.title = title === 'Eevent' ? title : `${title} | Eevent`
  }, [title])
  return (
    <>
      <header>
        <a href="/" className="wordmark">Eevent</a>
        <Navigation />
      </header>
      <main>{children}</main>
    </>
  )
}

function Navigation() {
  const { user, loaded, loginEnabled } = useSession()
  return (
    <nav aria-label="Main">
      <a href="/events">Your events</a>
      <a href="/settings">Settings</a>
      {user ? (
        <span className="me">
          {user.avatar && <img src={`https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.png?size=64`} alt="" width="28" height="28" />}
          <span>{user.name}</span>
        </span>
      ) : (
        loaded && loginEnabled && <button type="button" className="login" onClick={logIn}>Log in</button>
      )}
    </nav>
  )
}

export const LoginButton = () => <button type="button" onClick={logIn}>Log in with Discord</button>

export function Notice({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) {
  return (
    <Page title={title}>
      <div className="notice">
        <h1>{title}</h1>
        <p>{children}</p>
        {action ?? <a href="/" className="button">Create an event</a>}
      </div>
    </Page>
  )
}

export const Problem = ({ children }: { children: ReactNode }) =>
  children ? <p className="problem" role="alert">{children}</p> : null

export function CopyButton({ text, children, className }: { text: string; children: string; className?: string }) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle')
  const timer = useRef(0)
  useEffect(() => () => clearTimeout(timer.current), [])
  return (
    <button
      type="button"
      className={className}
      aria-live="polite"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text)
          setState('copied')
        } catch {
          setState('failed')
        }
        clearTimeout(timer.current)
        timer.current = window.setTimeout(() => setState('idle'), 2000)
      }}
    >
      {{ idle: children, copied: 'Copied', failed: 'Copy blocked' }[state]}
    </button>
  )
}

/** Asks once, in place, before doing something that can't be undone. */
export function ConfirmButton({ confirm, onConfirm, children }: { confirm: string; onConfirm: () => void; children: string }) {
  const [asking, setAsking] = useState(false)
  return (
    <button
      type="button"
      className="quiet"
      onBlur={() => setAsking(false)}
      onClick={() => {
        setAsking(!asking)
        if (asking) onConfirm()
      }}
    >
      {asking ? confirm : children}
    </button>
  )
}
