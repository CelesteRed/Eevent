import { toDate, type Day } from '../shared/days.ts'
import type { Hours } from '../shared/types.ts'

const dayFormat = new Intl.DateTimeFormat('en', { timeZone: 'UTC', month: 'short', day: 'numeric' })
export const shortDate = (day: Day) => dayFormat.format(toDate(day))

export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

/** 1110 becomes "6:30 PM". Past midnight it says so. */
export function clock(minutes: number): string {
  const hour = Math.floor(minutes / 60) % 24
  const time = `${hour % 12 || 12}:${String(minutes % 60).padStart(2, '0')} ${hour < 12 ? 'AM' : 'PM'}`
  return minutes === 1440 ? 'midnight' : minutes > 1440 ? `${time} the next day` : time
}
export const span = ({ from, to }: Hours) => `${clock(from)} to ${clock(to)}`

/** A Discord timestamp, which every reader sees in their own time zone. */
export const stamp = (instant: number, style = 'F') => `<t:${Math.floor(instant / 1000)}:${style}>`

export const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
