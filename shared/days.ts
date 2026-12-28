/**
 * A day is a plain 'YYYY-MM-DD' string with no time zone attached.
 * All arithmetic goes through UTC so daylight saving can never shift a date.
 */
export type Day = string
/** 'YYYY-MM' */
export type Month = string

const DAY_MS = 86_400_000

export const toDate = (day: Day) => new Date(`${day}T00:00:00Z`)
const fromDate = (date: Date): Day => date.toISOString().slice(0, 10)

export function isDay(value: unknown): value is Day {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const date = toDate(value)
  return !Number.isNaN(date.getTime()) && fromDate(date) === value
}

export const addDays = (day: Day, count: number): Day =>
  fromDate(new Date(toDate(day).getTime() + count * DAY_MS))

/** Every day from a to b inclusive, in either direction. */
export function dayRange(a: Day, b: Day): Day[] {
  const [start, end] = a <= b ? [a, b] : [b, a]
  const days: Day[] = []
  for (let day = start; day <= end; day = addDays(day, 1)) days.push(day)
  return days
}

/** Today on the viewer's own calendar. */
export function today(now = new Date()): Day {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

/** 0 = Sunday */
export const weekday = (day: Day) => toDate(day).getUTCDay()

export const monthOf = (day: Day): Month => day.slice(0, 7)

export function addMonths(month: Month, count: number): Month {
  const date = toDate(`${month}-01`)
  date.setUTCMonth(date.getUTCMonth() + count)
  return monthOf(fromDate(date))
}

export function daysInMonth(month: Month): Day[] {
  return dayRange(`${month}-01`, addDays(`${addMonths(month, 1)}-01`, -1))
}
