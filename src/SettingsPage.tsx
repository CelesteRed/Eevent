import { useCallback, useRef, useState, type CSSProperties, type FormEvent } from 'react'
import { ACCENTS, THEMES, type Profile, type Theme } from '../shared/types.ts'
import { deleteAccount, logOut, savePreferences } from './api.ts'
import { accentVars, type Hex } from './color.ts'
import { ColorPicker } from './ColorPicker.tsx'
import { HoursFields, isComplete, WeekdayField, ZoneField, type PartialHours } from './fields.tsx'
import { viewerTimeZone } from './format.ts'
import { useSession } from './session.tsx'
import { applyLook, isCustom, saveCustom, savedCustom, savedLook, type Look } from './storage.ts'
import { ConfirmButton, LoginButton, Page, Problem } from './ui.tsx'

const capital = (word: string) => word[0]!.toUpperCase() + word.slice(1)

export function SettingsPage() {
  const { user, loaded, loginEnabled, inviteUrl } = useSession()
  return (
    <Page title="Settings">
      <div className="column">
        <h1>Settings</h1>
        {loaded && <Appearance key={user?.id} />}
        {user && <ProfileForm user={user} />}
        {loaded && !user && loginEnabled && (
          <section className="offer">
            <h2>Account</h2>
            <p>Log in to keep your theme, usual hours and Minecraft username on every device.</p>
            <LoginButton />
          </section>
        )}
        {inviteUrl && (
          <section>
            <h2>Discord bot</h2>
            <p>Lets people run /event list, info and join in your server, and admins run /event create.</p>
            <a className="button plain" href={inviteUrl} target="_blank" rel="noreferrer">Add the bot to a server</a>
          </section>
        )}
        {user && <Account user={user} />}
      </div>
    </Page>
  )
}

function Appearance() {
  const { user, setUser } = useSession()
  const [look, setLook] = useState<Look>(savedLook)
  const [custom, setCustom] = useState<Hex>(() => (isCustom(look.accent) ? look.accent : savedCustom()))
  const [picking, setPicking] = useState(false)
  const [problem, setProblem] = useState('')
  const saving = useRef(0)
  const close = useCallback(() => setPicking(false), [])

  const change = (part: Partial<Look>) => {
    const next = { ...look, ...part }
    setLook(next)
    applyLook(next)
    setProblem('')
    if (!user) return
    // Dragging in the picker changes the color many times a second; only the one they settle on is sent.
    clearTimeout(saving.current)
    saving.current = window.setTimeout(() => {
      savePreferences(next).then(setUser, (error: Error) => setProblem(error.message))
    }, 300)
  }
  const pickCustom = (color: Hex) => {
    setCustom(color)
    saveCustom(color)
    change({ accent: color })
  }
  return (
    <section>
      <h2>Appearance</h2>
      <fieldset className="cards themes">
        <legend>Theme</legend>
        {THEMES.map((theme) => (
          <label key={theme} className="card">
            <span className="preview" aria-hidden="true">
              {theme === 'system'
                ? <><MiniCalendar theme="light" /><MiniCalendar theme="dark" half /></>
                : <MiniCalendar theme={theme} />}
            </span>
            <span className="name">
              <input type="radio" name="theme" checked={look.theme === theme} onChange={() => change({ theme })} />
              {capital(theme)}
              <ThemeIcon theme={theme} />
            </span>
          </label>
        ))}
      </fieldset>
      <fieldset className="cards accents">
        <legend>Calendar color</legend>
        {ACCENTS.map((accent) => (
          <label key={accent} className="card" data-accent={accent}>
            <span className="preview" aria-hidden="true"><MiniCalendar /></span>
            <span className="name">
              <input type="radio" name="accent" checked={look.accent === accent} onChange={() => { change({ accent }); close() }} />
              {capital(accent)}
            </span>
          </label>
        ))}
        <label className="card" data-accent="custom" style={accentVars(custom) as CSSProperties}>
          <span className="preview" aria-hidden="true"><MiniCalendar /></span>
          <span className="name">
            {/* A click also fires when it's already chosen, which is how the picker is reopened. */}
            <input type="radio" name="accent" checked={isCustom(look.accent)} onChange={() => change({ accent: custom })} onClick={() => setPicking(true)} />
            Custom
          </span>
        </label>
        {picking && <ColorPicker value={custom} onChange={pickCustom} onClose={close} />}
      </fieldset>
      <Problem>{problem}</Problem>
    </section>
  )
}

const PICKED = new Set([3, 4, 6, 7, 8, 12])

/** The site's own calendar in miniature, drawn with the real theme colors. */
function MiniCalendar({ theme, half }: { theme?: 'light' | 'dark'; half?: boolean }) {
  return (
    <span className={`scene ${theme ?? ''}${half ? ' half' : ''}`}>
      <span className="mini">
        <i className="line" />
        {Array.from({ length: 15 }, (_, i) => <i key={i} className={PICKED.has(i) ? 'on' : undefined} />)}
      </span>
    </span>
  )
}

const ICONS: Record<Theme, string> = {
  system: 'M3 4.5h14v9H3zM7.5 17h5M10 13.5V17',
  light: 'M10 6.8a3.2 3.2 0 1 1 0 6.4 3.2 3.2 0 0 1 0-6.4M10 2v1.5M10 16.5V18M2 10h1.5M16.5 10H18M4.3 4.3l1.1 1.1M14.6 14.6l1.1 1.1M4.3 15.7l1.1-1.1M14.6 5.4l1.1-1.1',
  dark: 'M16.5 12A7 7 0 0 1 8 3.5 7 7 0 1 0 16.5 12z',
}
const ThemeIcon = ({ theme }: { theme: Theme }) => (
  <svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true">
    <path d={ICONS[theme]} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
)

function ProfileForm({ user }: { user: Profile }) {
  const { setUser } = useSession()
  const [zone, setZone] = useState(user.timeZone ?? viewerTimeZone())
  const [weekdays, setWeekdays] = useState(user.usual?.weekdays ?? [])
  const [hours, setHours] = useState<PartialHours>(user.usual ?? { from: null, to: null })
  const [minecraft, setMinecraft] = useState(user.minecraft ?? '')
  const [status, setStatus] = useState<'idle' | 'saving' | 'saved'>('idle')
  const [problem, setProblem] = useState('')
  const touch = () => { setStatus('idle'); setProblem('') }

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (weekdays.length > 0 !== isComplete(hours)) {
      return setProblem(weekdays.length ? 'Choose the hours you’re usually free.' : 'Choose the days you’re usually free.')
    }
    setStatus('saving')
    setProblem('')
    try {
      const next = await savePreferences({
        timeZone: zone, minecraft: minecraft.trim() || null, usual: isComplete(hours) ? { weekdays, from: hours.from, to: hours.to } : null,
      })
      setUser(next)
      setMinecraft(next.minecraft ?? '')
      setStatus('saved')
    } catch (error) {
      setProblem((error as Error).message)
      setStatus('idle')
    }
  }

  return (
    <form onSubmit={submit} onChange={touch} noValidate>
      <section>
        <h2>Your usual hours</h2>
        <p>New replies start from these, on the site and in Discord. You can still change each one.</p>
        <ZoneField id="zone" label="Time zone" value={zone} onChange={setZone} />
        <WeekdayField value={weekdays} onChange={(next) => { setWeekdays(next); touch() }} />
        <HoursFields id="usual" value={hours} onChange={setHours} labels={['Free from', 'Until']} />
        {(weekdays.length > 0 || hours.from !== null) && (
          <button type="button" className="quiet" onClick={() => { setWeekdays([]); setHours({ from: null, to: null }); touch() }}>Clear usual hours</button>
        )}
      </section>
      <section>
        <h2>Minecraft</h2>
        <p>Shared with the organizer when you reply to an event that asks for it.</p>
        <label htmlFor="minecraft">Java username</label>
        <input id="minecraft" value={minecraft} maxLength={16} autoComplete="off" autoCapitalize="none" spellCheck={false} onChange={(e) => setMinecraft(e.target.value)} />
      </section>
      <Problem>{problem}</Problem>
      <button className="primary" disabled={status === 'saving'}>{{ idle: 'Save', saving: 'Saving…', saved: 'Saved' }[status]}</button>
    </form>
  )
}

function Account({ user }: { user: Profile }) {
  const [problem, setProblem] = useState('')
  const leave = (action: Promise<unknown>) => action.then(() => location.assign('/'), (error: Error) => setProblem(error.message))
  return (
    <section>
      <h2>Account</h2>
      <p>Logged in with Discord as @{user.username}.</p>
      <Problem>{problem}</Problem>
      <div className="pair">
        <button type="button" onClick={() => leave(logOut())}>Log out</button>
        <ConfirmButton confirm="Delete your profile and all your replies?" onConfirm={() => leave(deleteAccount())}>Delete account</ConfirmButton>
      </div>
      <p className="hint always">Deleting removes your profile and replies. Events you created stay up for their guests.</p>
    </section>
  )
}
