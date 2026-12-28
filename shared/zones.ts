import { addDays, toDate, type Day } from './days.ts'

const MINUTE = 60_000

const formatters = new Map<string, Intl.DateTimeFormat>()
function formatterFor(zone: string) {
  let format = formatters.get(zone)
  if (!format) {
    format = new Intl.DateTimeFormat('en-US', {
      timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric',
    })
    formatters.set(zone, format)
  }
  return format
}

/** What clocks in a zone read at an instant, as if that reading were UTC. */
function wallClock(instant: number, zone: string): number {
  const part: Record<string, number> = {}
  for (const { type, value } of formatterFor(zone).formatToParts(instant)) part[type] = Number(value)
  return Date.UTC(part.year!, part.month! - 1, part.day!, part.hour!, part.minute!)
}

/** Minutes ahead of UTC at an instant. */
export const offsetAt = (instant: number, zone: string) =>
  Math.round((wallClock(instant, zone) - Math.floor(instant / MINUTE) * MINUTE) / MINUTE)

const instants = new Map<string, Map<string, number>>()
let cached = 0
/** The instant when clocks in `zone` read `minutes` past midnight on `day`. */
export function toInstant(day: Day, minutes: number, zone: string): number {
  // Reading a zone's clock is slow, and most guests share a few zones and hours.
  const group = `${zone}|${minutes}`
  let days = instants.get(group)
  if (!days) instants.set(group, (days = new Map()))
  let instant = days.get(day)
  if (instant === undefined) {
    const wall = toDate(day).getTime() + minutes * MINUTE
    // The first guess can land on the wrong side of a clock change; the second corrects it.
    const guess = wall - offsetAt(wall, zone) * MINUTE
    instant = wall - offsetAt(guess, zone) * MINUTE
    if (++cached > 50_000) {
      instants.clear()
      cached = 0
    }
    days.set(day, instant)
  }
  return instant
}

export function toLocal(instant: number, zone: string): { day: Day; minutes: number } {
  const iso = new Date(wallClock(instant, zone)).toISOString()
  return { day: iso.slice(0, 10), minutes: Number(iso.slice(11, 13)) * 60 + Number(iso.slice(14, 16)) }
}

/** JavaScript engines still report some cities under names they no longer use. */
const RENAMED: Record<string, string> = {
  'Asia/Calcutta': 'Asia/Kolkata', 'Asia/Saigon': 'Asia/Ho_Chi_Minh', 'Asia/Katmandu': 'Asia/Kathmandu', 'Asia/Rangoon': 'Asia/Yangon',
  'Europe/Kiev': 'Europe/Kyiv', 'America/Godthab': 'America/Nuuk', 'America/Buenos_Aires': 'America/Argentina/Buenos_Aires',
  'Atlantic/Faeroe': 'Atlantic/Faroe', 'Asia/Ulan_Bator': 'Asia/Ulaanbaatar',
}
const modern = (zone: string) => RENAMED[zone] ?? zone

/** One name per zone, whichever alias was given, or null when it isn't one. */
export function parseZone(value: unknown): string | null {
  if (typeof value !== 'string' || !value) return null
  try {
    return modern(new Intl.DateTimeFormat('en', { timeZone: value }).resolvedOptions().timeZone)
  } catch {
    return null
  }
}

export const zoneName = (zone: string) => (zone.split('/').at(-1) ?? zone).replaceAll('_', ' ')

export function offsetLabel(zone: string, instant = Date.now()): string {
  const offset = offsetAt(instant, zone)
  const [hours, minutes] = [Math.floor(Math.abs(offset) / 60), Math.abs(offset) % 60]
  return `UTC${offset < 0 ? '-' : '+'}${hours}${minutes ? `:${String(minutes).padStart(2, '0')}` : ''}`
}

export const allZones = (): string[] => [...new Set([...Intl.supportedValuesOf('timeZone').map(modern), 'UTC'])]

/** Names people actually type that aren't cities in the zone list. */
const ALIASES: Record<string, string> = {
  est: 'America/New_York', edt: 'America/New_York', et: 'America/New_York', eastern: 'America/New_York',
  cst: 'America/Chicago', cdt: 'America/Chicago', ct: 'America/Chicago', central: 'America/Chicago', texas: 'America/Chicago',
  mst: 'America/Denver', mdt: 'America/Denver', mt: 'America/Denver', mountain: 'America/Denver',
  pst: 'America/Los_Angeles', pdt: 'America/Los_Angeles', pt: 'America/Los_Angeles', pacific: 'America/Los_Angeles',
  california: 'America/Los_Angeles', gmt: 'Europe/London', bst: 'Europe/London', uk: 'Europe/London', england: 'Europe/London',
  cet: 'Europe/Berlin', cest: 'Europe/Berlin', germany: 'Europe/Berlin', france: 'Europe/Paris', spain: 'Europe/Madrid',
  italy: 'Europe/Rome', netherlands: 'Europe/Amsterdam', poland: 'Europe/Warsaw', sweden: 'Europe/Stockholm',
  eet: 'Europe/Helsinki', msk: 'Europe/Moscow', ist: 'Asia/Kolkata', india: 'Asia/Kolkata', mumbai: 'Asia/Kolkata', delhi: 'Asia/Kolkata',
  jst: 'Asia/Tokyo', japan: 'Asia/Tokyo', kst: 'Asia/Seoul', korea: 'Asia/Seoul', china: 'Asia/Shanghai', beijing: 'Asia/Shanghai',
  philippines: 'Asia/Manila', pht: 'Asia/Manila', aest: 'Australia/Sydney', aedt: 'Australia/Sydney', melbourne: 'Australia/Melbourne',
  brazil: 'America/Sao_Paulo', nzst: 'Pacific/Auckland', 'new zealand': 'Pacific/Auckland', utc: 'UTC',
}

const simplify = (value: string) =>
  value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()

/** Best matches first, for whatever someone types: "new york", "PST", "Europe/Paris". */
export function searchZones(query: string, limit = 25): string[] {
  const wanted = simplify(query)
  const found = new Set<string>()
  const add = (zone: string | null | undefined) => zone && found.add(zone)
  if (!wanted) return []
  add(ALIASES[wanted])
  const zones = allZones().map((zone) => ({ zone, city: simplify(zoneName(zone)), full: simplify(zone) }))
  for (const z of zones) if (z.city === wanted || z.full === wanted) add(z.zone)
  for (const z of zones) if (z.city.startsWith(wanted)) add(z.zone)
  for (const [alias, zone] of Object.entries(ALIASES)) if (alias.startsWith(wanted)) add(zone)
  for (const z of zones) if (z.full.includes(wanted)) add(z.zone)
  return [...found].slice(0, limit)
}

/** Every local day an interval touches. */
export function localDays(start: number, end: number, zone: string): Day[] {
  const last = toLocal(end - 1, zone).day
  const days: Day[] = []
  for (let day = toLocal(start, zone).day; day <= last; day = addDays(day, 1)) days.push(day)
  return days
}
