import { addDays, toDate, type Day, type Month } from '../shared/days.ts'
import type { Reply } from '../shared/types.ts'
import { parseZone, toInstant, toLocal } from '../shared/zones.ts'

// The copy is English, so dates stay English too, in the reader's own regional style.
const locale = navigator.language.startsWith('en') ? navigator.language : 'en'
const formatter = (options: Intl.DateTimeFormatOptions) => {
  const format = new Intl.DateTimeFormat(locale, { ...options, timeZone: 'UTC' })
  return (day: Day) => format.format(toDate(day))
}

export const longDay = formatter({ weekday: 'long', month: 'long', day: 'numeric' })
export const shortDay = formatter({ weekday: 'short', month: 'short', day: 'numeric' })
const month = formatter({ month: 'long', year: 'numeric' })
export const monthName = (value: Month) => month(`${value}-01`)

// 2023-01-01 was a Sunday.
const names = (options: Intl.DateTimeFormatOptions) =>
  Array.from({ length: 7 }, (_, i) => formatter(options)(`2023-01-0${i + 1}`))
export const weekdayShort = names({ weekday: 'short' })
export const weekdayLong = names({ weekday: 'long' })

/** 0 = Sunday. Follows the reader's region where the browser knows it. */
export const weekStart: number = (() => {
  try {
    const intl = new Intl.Locale(navigator.language) as Intl.Locale & {
      getWeekInfo?: () => { firstDay: number }
      weekInfo?: { firstDay: number }
    }
    return ((intl.getWeekInfo?.() ?? intl.weekInfo)?.firstDay ?? 7) % 7
  } catch {
    return 0
  }
})()

export const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`

const list = new Intl.ListFormat(locale, { type: 'conjunction' })
export const nameList = (names: string[]) => list.format(names)

export const viewerTimeZone = () => parseZone(Intl.DateTimeFormat().resolvedOptions().timeZone) ?? 'UTC'

const time = new Intl.DateTimeFormat(locale, { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' })
const hour = new Intl.DateTimeFormat(locale, { hour: 'numeric', timeZone: 'UTC' })
const reading = (minutes: number) => new Date((minutes % 1440) * 60_000)
/** Minutes after midnight as a clock reading. Says so when it falls on the next day. */
export const clock = (minutes: number) => time.format(reading(minutes)) + (minutes >= 1440 ? ' next day' : '')
export const hourMark = (minutes: number) => hour.format(reading(minutes))

export const timeAt = (instant: number, zone: string) => clock(toLocal(instant, zone).minutes)
export const longDayAt = (instant: number, zone: string) => longDay(toLocal(instant, zone).day)
export const shortDayAt = (instant: number, zone: string) => shortDay(toLocal(instant, zone).day)
export const spanAt = (start: number, end: number, zone: string, joiner = 'to') => `${timeAt(start, zone)} ${joiner} ${timeAt(end, zone)}`

export const lengthLabel = (minutes: number) => (minutes < 60 ? `${minutes} minutes` : plural(minutes / 60, 'hour'))

const monthDay = new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric', timeZone: 'UTC' })

/** Someone's free times on another zone's clock, with days that share the same hours together. */
export function availability(reply: Reply, zone: string): { days: string; hours: string }[] {
  const groups = new Map<string, [first: Day, last: Day][]>()
  for (const { day, from, to } of reply.times) {
    const [start, end] = [toInstant(day, from, reply.timeZone), toInstant(day, to, reply.timeZone)]
    const local = toLocal(start, zone)
    const hours = to - from < 1440 ? spanAt(start, end, zone) : local.minutes ? `24 hours from ${timeAt(start, zone)}` : 'All day'
    const runs = groups.get(hours) ?? []
    groups.set(hours, runs)
    const last = runs.at(-1)
    if (last && addDays(last[1], 1) === local.day) last[1] = local.day
    else runs.push([local.day, local.day])
  }
  return [...groups].map(([hours, runs]) => ({
    hours,
    days: runs.length === 1 && runs[0]![0] === runs[0]![1]
      ? shortDay(runs[0]![0])
      : runs.map(([first, last]) => monthDay.formatRange(toDate(first), toDate(last))).join(', '),
  }))
}
