import { addDays, isDay, today, type Day } from '../shared/days.ts'
import {
  ACCENTS, DURATIONS, LIMITS, THEMES,
  type Accent, type DayHours, type EventSetup, type Hours, type ReplyInput, type Theme, type Usual,
} from '../shared/types.ts'
import { parseZone } from '../shared/zones.ts'

/** A problem the person can act on. The message is shown to them as is. */
export class UserError extends Error {
  status: 400 | 401 | 403 | 404 | 409
  constructor(status: 400 | 401 | 403 | 404 | 409, message: string) {
    super(message)
    this.status = status
  }
}

type Body = Record<string, unknown>
const bad = (message: string) => new UserError(400, message)
const isObject = (value: unknown): value is Body => typeof value === 'object' && value !== null && !Array.isArray(value)

export function object(value: unknown): Body {
  if (!isObject(value)) throw bad('Expected a JSON object.')
  return value
}

export function text(value: unknown, label: string, max: number, required = true): string {
  const result = typeof value === 'string' ? value.trim() : ''
  if (required && !result) throw bad(`${label} is required.`)
  if (result.length > max) throw bad(`${label} can be at most ${max} characters.`)
  return result
}

function zone(value: unknown): string {
  const result = parseZone(value)
  if (!result) throw bad('Choose a time zone.')
  return result
}

function hours(value: unknown): Hours {
  const { from, to } = object(value)
  const valid =
    Number.isInteger(from) && Number.isInteger(to) &&
    (from as number) >= 0 && (from as number) < 1440 && (to as number) > (from as number) && (to as number) <= (from as number) + 1440
  if (!valid) throw bad('Choose a start and an end time.')
  return { from: from as number, to: to as number }
}

export function parseSetup(value: unknown): EventSetup {
  const body = object(value)
  const title = text(body.title, 'Event name', LIMITS.title)
  const details = text(body.details, 'Details', LIMITS.details, false)
  if (!Array.isArray(body.days) || !body.days.every(isDay)) throw bad('Days must be a list of dates.')
  const days = [...new Set<Day>(body.days)].sort()
  if (days.length === 0) throw bad('Pick at least one day.')
  if (days.length > LIMITS.days) throw bad(`Pick at most ${LIMITS.days} days.`)
  if (days.at(-1)! < addDays(today(), -1)) throw bad('Pick at least one day that hasn’t passed.')
  const duration = Number(body.duration)
  if (!DURATIONS.includes(duration)) throw bad('Choose how long the event lasts.')
  const open = hours(body.hours)
  if (open.to - open.from < duration) throw bad('The event doesn’t fit in the hours you can host.')
  return { title, details, days, duration, hours: open, timeZone: zone(body.timeZone), askMinecraft: body.askMinecraft === true }
}

/** The organizer may settle on any time ahead, whether or not guests were asked about it. */
export function parseStart(value: unknown): number {
  if (!Number.isInteger(value) || (value as number) % 60_000) throw bad('Enter a date and a time.')
  const ahead = (value as number) - Date.now()
  if (ahead <= 0) throw bad('That time has passed.')
  if (ahead > 2 * 366 * 86_400_000) throw bad('Choose a time within the next two years.')
  return value as number
}

export function parseMinecraft(value: unknown): string | null {
  const name = typeof value === 'string' ? value.trim() : ''
  if (!name) return null
  if (!/^\w{3,16}$/.test(name)) throw bad('Minecraft usernames are 3 to 16 letters, numbers or underscores.')
  return name
}

export function parseReply(value: unknown, event: EventSetup): ReplyInput {
  const body = object(value)
  // Guests answer on their own calendar, which can be a day either side of the organizer's.
  const allowed = new Set(event.days.flatMap((day) => [addDays(day, -1), day, addDays(day, 1)]))
  if (!Array.isArray(body.times)) throw bad('Times must be a list.')
  const times = body.times.map((entry): DayHours => {
    const { day, ...span } = object(entry)
    if (!isDay(day) || !allowed.has(day)) throw bad('One of those days isn’t offered for this event.')
    return { day, ...hours(span) }
  })
  if (new Set(times.map((t) => t.day)).size !== times.length) throw bad('Each day can only be listed once.')
  return {
    name: text(body.name, 'Your name', LIMITS.name),
    timeZone: zone(body.timeZone),
    times: times.sort((a, b) => a.day.localeCompare(b.day)),
    minecraft: event.askMinecraft ? parseMinecraft(body.minecraft) : null,
  }
}

export interface Preferences {
  theme?: Theme
  accent?: Accent
  timeZone?: string | null
  minecraft?: string | null
  usual?: Usual | null
}

export function parsePreferences(value: unknown): Preferences {
  const body = object(value)
  const result: Preferences = {}
  if ('theme' in body) {
    if (!THEMES.includes(body.theme as Theme)) throw bad('Unknown theme.')
    result.theme = body.theme as Theme
  }
  if ('accent' in body) {
    const accent = String(body.accent).toLowerCase() as Accent
    if (!(ACCENTS as readonly string[]).includes(accent) && !/^#[0-9a-f]{6}$/.test(accent)) throw bad('Unknown color.')
    result.accent = accent
  }
  if ('timeZone' in body) result.timeZone = body.timeZone === null ? null : zone(body.timeZone)
  if ('minecraft' in body) result.minecraft = parseMinecraft(body.minecraft)
  if ('usual' in body) result.usual = body.usual === null ? null : parseUsual(body.usual)
  return result
}

function parseUsual(value: unknown): Usual {
  const { weekdays, ...span } = object(value)
  if (!Array.isArray(weekdays) || !weekdays.length || !weekdays.every((d) => Number.isInteger(d) && d >= 0 && d <= 6)) {
    throw bad('Pick at least one weekday.')
  }
  return { weekdays: [...new Set<number>(weekdays)].sort(), ...hours(span) }
}
