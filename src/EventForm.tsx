import { useState, type FormEvent } from 'react'
import { addMonths, daysInMonth, monthOf, today, type Day } from '../shared/days.ts'
import { DURATIONS, LIMITS, type EventSetup } from '../shared/types.ts'
import { DayPicker } from './Calendar.tsx'
import { HoursFields, isComplete, ZoneField, type PartialHours } from './fields.tsx'
import { lengthLabel, monthName, plural, viewerTimeZone } from './format.ts'
import { Problem } from './ui.tsx'

const MONTHS_AHEAD = 18

interface Props {
  heading: string
  lede: string
  initial?: Partial<EventSetup>
  servers?: { id: string; name: string }[]
  action: string
  onSubmit: (setup: EventSetup, serverId: string | null) => Promise<unknown>
  onCancel?: () => void
}

/** Creating an event, finishing one started in Discord, and editing one are all this form. */
export function EventForm({ heading, lede, initial = {}, servers = [], action, onSubmit, onCancel }: Props) {
  const now = today()
  const thisMonth = monthOf(now)

  const [title, setTitle] = useState(initial.title ?? '')
  const [details, setDetails] = useState(initial.details ?? '')
  const [days, setDays] = useState<Set<Day>>(() => new Set(initial.days?.filter((day) => day >= now)))
  const [duration, setDuration] = useState(initial.duration ?? 60)
  const [hours, setHours] = useState<PartialHours>(initial.hours ?? { from: 9 * 60, to: 23 * 60 })
  const [timeZone, setTimeZone] = useState(initial.timeZone ?? viewerTimeZone())
  const [askMinecraft, setAskMinecraft] = useState(initial.askMinecraft ?? false)
  const [serverId, setServerId] = useState('')
  const [problem, setProblem] = useState('')
  const [busy, setBusy] = useState(false)
  const [offset, setOffset] = useState(() => {
    const first = [...days].sort()[0]
    if (first) {
      let months = 0
      while (addMonths(thisMonth, months) < monthOf(first) && months < MONTHS_AHEAD - 2) months++
      return months
    }
    // Late in a month there is little of it left to pick from, so open on the next one.
    return daysInMonth(thisMonth).filter((day) => day >= now).length < 14 ? 1 : 0
  })
  const months = [addMonths(thisMonth, offset), addMonths(thisMonth, offset + 1)]

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!title.trim()) {
      document.getElementById('title')?.focus()
      return setProblem('Give the event a name.')
    }
    if (days.size === 0) return setProblem('Pick at least one day on the calendar.')
    if (days.size > LIMITS.days) return setProblem(`Pick at most ${LIMITS.days} days.`)
    if (!isComplete(hours) || hours.to - hours.from < duration) return setProblem('The event doesn’t fit in the hours you can host.')
    setBusy(true)
    setProblem('')
    try {
      await onSubmit({ title: title.trim(), details, days: [...days].sort(), duration, hours, timeZone, askMinecraft }, serverId || null)
    } catch (error) {
      setProblem((error as Error).message)
      setBusy(false)
    }
  }

  // Any change can be the fix, so a stale complaint never lingers.
  return (
    <form className="split" onSubmit={submit} onChange={() => setProblem('')} noValidate>
      <div className="intro">
        <h1>{heading}</h1>
        <p className="lede">{lede}</p>
        <label htmlFor="title">Event name</label>
        <input id="title" value={title} maxLength={LIMITS.title} autoComplete="off" onChange={(e) => setTitle(e.target.value)} />
        <label htmlFor="details">Details <span>(optional)</span></label>
        <textarea id="details" rows={2} value={details} maxLength={LIMITS.details} onChange={(e) => setDetails(e.target.value)} />
        <HoursFields id="hours" value={hours} onChange={setHours} labels={['Earliest start', 'Latest finish']} />
        <div className="pairs">
          <div>
            <label htmlFor="duration">Length</label>
            <select id="duration" value={duration} onChange={(e) => setDuration(Number(e.target.value))}>
              {DURATIONS.map((minutes) => <option key={minutes} value={minutes}>{lengthLabel(minutes)}</option>)}
            </select>
          </div>
          <ZoneField id="zone" label="Your time zone" value={timeZone} onChange={setTimeZone} />
        </div>
        {servers.length > 0 && (
          <>
            <label htmlFor="server">Discord server <span>(optional)</span></label>
            <select id="server" value={serverId} onChange={(e) => setServerId(e.target.value)}>
              <option value="">None</option>
              {servers.map((server) => <option key={server.id} value={server.id}>{server.name}</option>)}
            </select>
          </>
        )}
        <label className="check">
          <input type="checkbox" checked={askMinecraft} onChange={(e) => setAskMinecraft(e.target.checked)} />
          Ask for Minecraft usernames
        </label>
      </div>

      <div className="board">
        <div className="toolbar">
          <p>Days to offer</p>
          <button type="button" className="quiet" hidden={days.size === 0} onClick={() => setDays(new Set())}>Clear</button>
          <div className="pager">
            <button type="button" aria-label="Earlier month" disabled={offset === 0} onClick={() => setOffset(offset - 1)}>
              <Chevron flip />
            </button>
            <button type="button" aria-label="Later month" disabled={offset >= MONTHS_AHEAD - 2} onClick={() => setOffset(offset + 1)}>
              <Chevron />
            </button>
          </div>
        </div>
        <DayPicker months={months} isOpen={(day) => day >= now} value={days} onChange={(next) => { setDays(next); setProblem('') }} />
        <p className="hint">Drag to select a range. Click a weekday to select all of them.</p>
      </div>

      <div className="action">
        <Problem>{problem}</Problem>
        <button className="primary" disabled={busy}>
          {busy ? 'Saving…' : days.size ? `${action} with ${plural(days.size, 'day')}` : action}
        </button>
        {onCancel && <button type="button" onClick={onCancel}>Cancel</button>}
        <Elsewhere days={days} months={months} />
      </div>
    </form>
  )
}

/** Picked days on months that are out of view would otherwise be easy to forget. */
function Elsewhere({ days, months }: { days: Set<Day>; months: string[] }) {
  const hidden = [...new Set([...days].map(monthOf))].filter((month) => !months.includes(month)).sort()
  if (!hidden.length) return null
  return <p className="hint always">Includes days in {hidden.map(monthName).join(', ')}.</p>
}

const Chevron = ({ flip }: { flip?: boolean }) => (
  <svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true" style={flip ? { transform: 'scaleX(-1)' } : undefined}>
    <path d="m7.5 4.5 5.5 5.5-5.5 5.5" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
)
