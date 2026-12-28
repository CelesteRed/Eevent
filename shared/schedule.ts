import type { Day } from './days.ts'
import { STEP, type EventSetup, type Reply } from './types.ts'
import { localDays, offsetAt, toInstant } from './zones.ts'

const MINUTE = 60_000
const WAKING = 6 * 60

type Timing = Pick<EventSetup, 'days' | 'hours' | 'duration' | 'timeZone'>
type Interval = [start: number, end: number]

/**
 * The offered days as they fall on a guest's own calendar. Evening in New York is the next
 * morning in Tokyo, so a guest far away may be asked about different dates than the organizer
 * picked. Dates that only overlap while the guest is asleep are left out, unless that would
 * drop an offered day entirely.
 */
export function guestDays(event: Timing, zone: string): Day[] {
  const result = new Set<Day>()
  for (const offered of event.days) {
    const start = toInstant(offered, event.hours.from, event.timeZone)
    const end = toInstant(offered, event.hours.to, event.timeZone)
    const touched = localDays(start, end, zone)
    const awake = touched.filter((day) => {
      const from = Math.max(start, toInstant(day, WAKING, zone))
      const to = Math.min(end, toInstant(day, 24 * 60, zone))
      return to - from >= event.duration * MINUTE
    })
    for (const day of awake.length ? awake : touched) result.add(day)
  }
  return [...result].sort()
}

/** A guest's free time on the shared timeline, with touching spans joined. */
function freeIntervals(reply: Reply): Interval[] {
  const spans = reply.times
    .map((t): Interval => [toInstant(t.day, t.from, reply.timeZone), toInstant(t.day, t.to, reply.timeZone)])
    .sort((a, b) => a[0] - b[0])
  const joined: Interval[] = []
  for (const span of spans) {
    const last = joined.at(-1)
    if (last && span[0] <= last[1]) last[1] = Math.max(last[1], span[1])
    else joined.push([...span])
  }
  return joined
}

export interface Start {
  /** Organizer's day. */
  day: Day
  start: number
  /** People free for the whole event. */
  count: number
}

/** A stretch of start times that suit exactly the same people. */
export interface Opening {
  day: Day
  start: number
  /** The latest start in the stretch. */
  lastStart: number
  end: number
  /** Indexes into the replies. */
  free: number[]
}

export interface Schedule {
  starts: Start[]
  /** Most people first, then the most room to move, then earliest. At most one per day. */
  best: Opening[]
  /** The most people any single start gets, per day. */
  peak: Map<Day, number>
  /** Indexes of the replies free for the whole event from a given start. */
  freeAt: (start: number) => number[]
}

/** The first start at or after an instant. */
function firstFrom(starts: Start[], instant: number): number {
  let low = 0
  let high = starts.length
  while (low < high) {
    const middle = (low + high) >> 1
    if (starts[middle]!.start < instant) low = middle + 1
    else high = middle
  }
  return low
}

export function schedule(event: Timing, replies: Reply[], now = 0): Schedule {
  const length = event.duration * MINUTE
  const starts: Start[] = []
  for (const day of event.days) {
    for (let at = event.hours.from; at + event.duration <= event.hours.to; at += STEP) {
      const start = toInstant(day, at, event.timeZone)
      // A clock change can map two readings to one instant.
      if (start > (starts.at(-1)?.start ?? -Infinity)) starts.push({ day, start, count: 0 })
    }
  }

  // Only note where people become free or stop being free. Between two notes nobody changes,
  // so the count is a running sum and the stretch suits the same people throughout.
  const intervals = replies.map(freeIntervals)
  const change = new Int32Array(starts.length + 1)
  const edge = new Uint8Array(starts.length + 1)
  for (const spans of intervals) {
    for (const [from, to] of spans) {
      const first = firstFrom(starts, from)
      const after = firstFrom(starts, to - length + 1)
      if (after <= first) continue
      change[first]!++
      change[after]!--
      edge[first] = edge[after] = 1
    }
  }

  const covers = (spans: Interval[], start: number) => {
    let low = 0
    let high = spans.length
    while (low < high) {
      const middle = (low + high) >> 1
      if (spans[middle]![0] <= start) low = middle + 1
      else high = middle
    }
    // Spans never overlap, so only the last one to begin by then can still be running.
    return low > 0 && start + length <= spans[low - 1]![1]
  }
  const freeAt = (start: number) => {
    const free: number[] = []
    intervals.forEach((spans, index) => {
      if (covers(spans, start)) free.push(index)
    })
    return free
  }

  const peak = new Map<Day, number>(event.days.map((day) => [day, 0]))
  const openings: (Omit<Opening, 'free'> & { count: number })[] = []
  let count = 0
  let open = false
  starts.forEach((s, i) => {
    s.count = count += change[i]!
    peak.set(s.day, Math.max(peak.get(s.day)!, count))
    if (s.start < now || count === 0) {
      open = false
      return
    }
    const last = openings.at(-1)
    if (open && last?.day === s.day && !edge[i]) {
      last.lastStart = s.start
      last.end = s.start + length
    } else {
      openings.push({ day: s.day, start: s.start, lastStart: s.start, end: s.start + length, count })
    }
    open = true
  })

  openings.sort((a, b) => b.count - a.count || b.lastStart - b.start - (a.lastStart - a.start) || a.start - b.start)
  const seen = new Set<Day>()
  const best = openings
    .filter((o) => !seen.has(o.day) && seen.add(o.day))
    .map(({ count: _, ...opening }) => ({ ...opening, free: freeAt(opening.start) }))
  return { starts, best, peak, freeAt }
}

/** The offered day whose hosting hours hold the whole event, or null when the organizer never offered that time. */
export const offeredDay = (event: Timing, start: number): Day | null =>
  event.days.find((day) =>
    start >= toInstant(day, event.hours.from, event.timeZone) &&
    start + event.duration * MINUTE <= toInstant(day, event.hours.to, event.timeZone)) ?? null

export interface ZoneRow {
  /** Zones whose clocks agree on this day share a row. */
  zones: string[]
  people: number[]
  /** People free, per half-hour column. */
  free: number[]
}

export interface DayChart {
  columns: number[]
  /** Reply indexes free in each column. */
  free: number[][]
  rows: ZoneRow[]
}

/** Availability across the hosting hours of one day, split by time zone. */
export function dayChart(event: Timing, replies: Reply[], day: Day): DayChart {
  const columns: number[] = []
  for (let at = event.hours.from; at < event.hours.to; at += STEP) columns.push(toInstant(day, at, event.timeZone))
  const free: number[][] = columns.map(() => [])
  const groups = new Map<number, ZoneRow>()

  replies.forEach((reply, index) => {
    const offset = offsetAt(columns[0]!, reply.timeZone)
    let row = groups.get(offset)
    if (!row) groups.set(offset, (row = { zones: [], people: [], free: columns.map(() => 0) }))
    if (!row.zones.includes(reply.timeZone)) row.zones.push(reply.timeZone)
    row.people.push(index)
    const intervals = freeIntervals(reply)
    columns.forEach((start, c) => {
      if (intervals.some(([from, to]) => from <= start && start + STEP * MINUTE <= to)) {
        free[c]!.push(index)
        row.free[c]!++
      }
    })
  })

  const rows = [...groups].sort(([a], [b]) => a - b).map(([, row]) => row)
  return { columns, free, rows }
}
