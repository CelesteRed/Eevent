import type { EventView } from '../shared/types.ts'

const escape = (value: string) => value.replace(/[\\;,]/g, '\\$&').replace(/\r?\n/g, '\\n')
const stamp = (instant: number) => new Date(instant).toISOString().replace(/[-:]|\.\d+/g, '')

/** Lines over 75 octets must be folded (RFC 5545, 3.1). */
function fold(line: string): string {
  const encoder = new TextEncoder()
  let out = ''
  let size = 0
  for (const char of line) {
    const bytes = encoder.encode(char).length
    if (size + bytes > 74) {
      out += '\r\n '
      size = 1
    }
    out += char
    size += bytes
  }
  return out
}

export function calendarFile(event: EventView, start: number): string {
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Eevent//EN',
    'BEGIN:VEVENT',
    `UID:${event.id}@eevent`,
    `DTSTAMP:${stamp(Date.now())}`,
    `DTSTART:${stamp(start)}`,
    `DTEND:${stamp(start + event.duration * 60_000)}`,
    `SUMMARY:${escape(event.title)}`,
    ...(event.details ? [`DESCRIPTION:${escape(event.details)}`] : []),
    'END:VEVENT',
    'END:VCALENDAR',
    '',
  ].map(fold).join('\r\n')
}

export function downloadCalendarFile(event: EventView, start: number) {
  const url = URL.createObjectURL(new Blob([calendarFile(event, start)], { type: 'text/calendar' }))
  const link = document.createElement('a')
  link.href = url
  link.download = `${event.title.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'event'}.ics`
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
