import { useMemo } from 'react'
import { STEP, type Hours } from '../shared/types.ts'
import { allZones, offsetAt, offsetLabel, zoneName } from '../shared/zones.ts'
import { clock, weekdayLong, weekdayShort, weekStart } from './format.ts'

const DAY = 1440
const steps = (from: number, to: number) => Array.from({ length: Math.floor((to - from) / STEP) + 1 }, (_, i) => from + i * STEP)

export type PartialHours = { from: number | null; to: number | null }
export const isComplete = (hours: PartialHours): hours is Hours => hours.from !== null && hours.to !== null

interface HoursProps {
  id: string
  value: PartialHours
  onChange: (next: PartialHours) => void
  labels: [from: string, to: string]
  /** Hides the visible labels where a heading already gives them. */
  compact?: boolean
}

export function HoursFields({ id, value, onChange, labels, compact }: HoursProps) {
  const setFrom = (from: number) => {
    // Keep the end where it was on the clock, on whichever day puts it after the start.
    const end = value.to === null ? null : value.to % DAY
    onChange({ from, to: end === null ? null : end > from ? end : end + DAY })
  }
  const from = value.from ?? 0
  return (
    <div className="hours">
      <div>
        <label htmlFor={`${id}-from`} className={compact ? 'hidden' : undefined}>{labels[0]}</label>
        <select id={`${id}-from`} value={value.from ?? ''} onChange={(e) => setFrom(Number(e.target.value))}>
          {value.from === null && <option value="" disabled>Start</option>}
          {steps(0, DAY - STEP).map((m) => <option key={m} value={m}>{clock(m)}</option>)}
        </select>
      </div>
      <div>
        <label htmlFor={`${id}-to`} className={compact ? 'hidden' : undefined}>{labels[1]}</label>
        <select id={`${id}-to`} value={value.to ?? ''} disabled={value.from === null} onChange={(e) => onChange({ ...value, to: Number(e.target.value) })}>
          {value.to === null && <option value="" disabled>End</option>}
          {steps(from + STEP, from + DAY).map((m) => <option key={m} value={m}>{m === DAY ? 'Midnight' : clock(m)}</option>)}
        </select>
      </div>
    </div>
  )
}

export function ZoneField({ id, label, value, onChange }: { id: string; label: string; value: string; onChange: (zone: string) => void }) {
  const zones = useMemo(() => {
    const now = Date.now()
    return allZones()
      .map((zone) => ({ zone, offset: offsetAt(now, zone), name: zoneName(zone) }))
      .sort((a, b) => a.name.localeCompare(b.name))
  }, [])
  return (
    <div>
      <label htmlFor={id}>{label}</label>
      <select id={id} value={value} onChange={(e) => onChange(e.target.value)}>
        {!zones.some((z) => z.zone === value) && <option value={value}>{zoneName(value)} ({offsetLabel(value)})</option>}
        {zones.map(({ zone, name }) => <option key={zone} value={zone}>{name} ({offsetLabel(zone)})</option>)}
      </select>
    </div>
  )
}

export function WeekdayField({ value, onChange }: { value: number[]; onChange: (next: number[]) => void }) {
  return (
    <div className="weekdays" role="group" aria-label="Weekdays">
      {Array.from({ length: 7 }, (_, i) => (i + weekStart) % 7).map((day) => (
        <button
          key={day}
          type="button"
          aria-pressed={value.includes(day)}
          aria-label={weekdayLong[day]}
          onClick={() => onChange(value.includes(day) ? value.filter((d) => d !== day) : [...value, day])}
        >
          {weekdayShort[day]}
        </button>
      ))}
    </div>
  )
}
