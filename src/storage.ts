import type { Accent, Theme } from '../shared/types.ts'
import { accentVars, type Hex } from './color.ts'

/** People can use the site without an account, so each browser remembers the links and replies it created. */
export interface OwnEvent {
  id: string
  key: string
  title: string
}

function read<T>(key: string, fallback: T): T {
  try {
    return (JSON.parse(localStorage.getItem(key) ?? 'null') as T | null) ?? fallback
  } catch {
    return fallback
  }
}

function write(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // Storage is blocked or full. The links themselves still work.
  }
}

const EVENTS = 'eevent.events'
const TOKENS = 'eevent.replies'

export const ownEvents = () => read<OwnEvent[]>(EVENTS, [])
export const forgetEvent = (id: string) => write(EVENTS, ownEvents().filter((e) => e.id !== id))
export const rememberEvent = (event: OwnEvent) =>
  write(EVENTS, [event, ...ownEvents().filter((e) => e.id !== event.id)])

const tokens = () => read<Record<string, string>>(TOKENS, {})
export const replyToken = (eventId: string): string | undefined => tokens()[eventId]
export const saveReplyToken = (eventId: string, token: string) => write(TOKENS, { ...tokens(), [eventId]: token })
export function dropReplyToken(eventId: string) {
  const { [eventId]: _, ...rest } = tokens()
  write(TOKENS, rest)
}

export interface Look {
  theme: Theme
  accent: Accent
}
const LOOK = 'eevent.look' // also read by public/theme.js
export function savedLook(): Look {
  const { theme = 'system', accent = 'red' } = read<Partial<Look>>(LOOK, {})
  // Pink made way for custom colors.
  return { theme, accent: (accent as string) === 'pink' ? '#c81e6e' : accent }
}
export const isCustom = (accent: Accent): accent is Hex => accent.startsWith('#')
export function applyLook(look: Look) {
  const vars = isCustom(look.accent) ? accentVars(look.accent) : undefined
  write(LOOK, { theme: look.theme, accent: look.accent, vars })
  const { dataset, style } = document.documentElement
  if (look.theme === 'system') delete dataset.theme
  else dataset.theme = look.theme
  dataset.accent = vars ? 'custom' : look.accent
  for (const [name, value] of Object.entries(vars ?? {})) style.setProperty(name, value)
}

const CUSTOM = 'eevent.custom'
/** The last custom color, so trying a named one doesn't lose it. */
export const savedCustom = (): Hex => read<Hex>(CUSTOM, '#d97fff')
export const saveCustom = (color: Hex) => write(CUSTOM, color)

const RETURN = 'eevent.return'
/** Kept in this tab rather than sent through Discord, because the address may hold an organizer key. */
export function logIn() {
  try {
    sessionStorage.setItem(RETURN, location.pathname + location.hash)
  } catch {
    // Without storage they land on their events instead.
  }
  location.assign('/api/auth/login')
}
export function returnPath(): string {
  try {
    const path = sessionStorage.getItem(RETURN)
    if (path?.startsWith('/') && !path.startsWith('//') && !path.startsWith('/logged-in')) return path
  } catch {
    // Fall through.
  }
  return '/events'
}
