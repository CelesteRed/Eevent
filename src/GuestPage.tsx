import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { monthOf, today, weekday, type Day } from '../shared/days.ts'
import { guestDays, schedule } from '../shared/schedule.ts'
import { LIMITS, type EventView, type Hours, type Reply, type ReplyInput } from '../shared/types.ts'
import { toInstant, zoneName } from '../shared/zones.ts'
import { ApiError, getEvent, getMyReply, saveReply } from './api.ts'
import { DayPicker } from './Calendar.tsx'
import { HoursFields, isComplete, ZoneField, type PartialHours } from './fields.tsx'
import { lengthLabel, longDayAt, plural, shortDay, spanAt, viewerTimeZone } from './format.ts'
import { downloadCalendarFile } from './ics.ts'
import { useSession } from './session.tsx'
import { replyToken, saveReplyToken } from './storage.ts'
import { LoginButton, Notice, Page, Problem } from './ui.tsx'

const unset: PartialHours = { from: null, to: null }
const same = (a: Hours, b: PartialHours) => a.from === b.from && a.to === b.to

export function GuestPage({ id }: { id: string }) {
  const session = useSession()
  const [event, setEvent] = useState<EventView | null>(null)
  const [saved, setSaved] = useState<Reply | null>(null)
  const [loadError, setLoadError] = useState('')

  useEffect(() => {
    Promise.all([getEvent(id), getMyReply(id, replyToken(id))]).then(
      ([found, { reply }]) => {
        setSaved(reply)
        setEvent(found)
      },
      (error: Error) => setLoadError(error.message),
    )
  }, [id])

  if (loadError) return <Notice title="Can’t open this event">{loadError}</Notice>
  // The form starts from the account's defaults, so it waits for both.
  if (!event || !session.loaded) return <Page title="Eevent"><p className="loading" role="status">Loading…</p></Page>
  if (event.status === 'draft') return <Notice title={event.title}>The organizer is still setting this up. Try again soon.</Notice>
  if (event.finalStart) return <Settled event={event} start={event.finalStart} reply={saved} />
  if (event.days.at(-1)! < today()) return <Notice title={event.title}>Every day offered for this event has passed.</Notice>
  return <ReplyForm event={event} saved={saved} onSaved={setSaved} onEvent={setEvent} />
}

const Heading = ({ event }: { event: EventView }) => (
  <>
    <h1>{event.title}</h1>
    {event.details && <p className="details">{event.details}</p>}
  </>
)

function Settled({ event, start, reply }: { event: EventView; start: number; reply: Reply | null }) {
  const zone = reply?.timeZone ?? viewerTimeZone()
  const end = start + event.duration * 60_000
  const free = reply && schedule(event, [reply]).freeAt(start).length > 0
  return (
    <Page title={event.title}>
      <div className="settled">
        <Heading event={event} />
        <p className="final"><strong>{longDayAt(start, zone)}</strong> {spanAt(start, end, zone)}</p>
        <p>
          Shown in {zoneName(zone)} time.
          {reply && (free ? ' You said you’re free then.' : ' You didn’t mark this time as free.')}
        </p>
        <button type="button" onClick={() => downloadCalendarFile(event, start)}>Add to calendar</button>
      </div>
    </Page>
  )
}

interface FormProps {
  event: EventView
  saved: Reply | null
  onSaved: (reply: Reply) => void
  onEvent: (event: EventView) => void
}

function ReplyForm({ event, saved, onSaved, onEvent }: FormProps) {
  const { user, loginEnabled, setUser } = useSession()
  const now = today()

  const [name, setName] = useState(saved?.name ?? user?.name ?? '')
  const [minecraft, setMinecraft] = useState(saved?.minecraft ?? user?.minecraft ?? '')
  const [zone, setZone] = useState(saved?.timeZone ?? user?.timeZone ?? viewerTimeZone())
  const offered = useMemo(() => guestDays(event, zone).filter((day) => day >= now), [event, zone, now])
  const [days, setDays] = useState<Set<Day>>(
    () => new Set(saved ? saved.times.map((t) => t.day) : offered.filter((day) => user?.usual?.weekdays.includes(weekday(day)))),
  )
  const [usual, setUsual] = useState<PartialHours>(() => (saved ? mostCommon(saved.times) : (user?.usual ?? unset)))
  /** Days that differ from the usual hours. */
  const [special, setSpecial] = useState<Map<Day, PartialHours>>(
    () => new Map(saved?.times.filter((t) => !same(t, usual)).map(({ day, from, to }) => [day, { from, to }])),
  )
  const [perDay, setPerDay] = useState(special.size > 0)
  const [problem, setProblem] = useState('')
  const [busy, setBusy] = useState(false)

  const offeredSet = new Set(offered)
  const chosen = offered.filter((day) => days.has(day))
  const hoursOn = (day: Day) => (perDay && special.get(day)) || usual
  const times = chosen.flatMap((day) => {
    const hours = hoursOn(day)
    return isComplete(hours) ? [{ day, from: hours.from, to: hours.to }] : []
  })
  const reply: ReplyInput = { name: name.trim(), timeZone: zone, times, minecraft: minecraft.trim() || null }
  const complete = times.length === chosen.length
  const upcoming = saved?.times.filter((t) => offeredSet.has(t.day))
  const changed =
    !saved || !complete || saved.name !== reply.name || saved.timeZone !== zone ||
    (event.askMinecraft && saved.minecraft !== reply.minecraft) ||
    JSON.stringify(upcoming?.map(({ day, from, to }) => [day, from, to])) !== JSON.stringify(times.map((t) => [t.day, t.from, t.to]))

  // Someone in Tokyo entering evenings for a New York evening should find out now, not later.
  const missesHosting = useMemo(() => {
    if (!times.length) return false
    const only = schedule(event, [{ ...reply, id: '', discord: null, avatar: null }])
    return ![...only.peak.values()].some((count) => count > 0)
  }, [event, zone, JSON.stringify(times)])

  const hosting = (() => {
    const first = event.days.find((day) => day >= now) ?? event.days[0]!
    const at = (minutes: number) => toInstant(first, minutes, event.timeZone)
    return spanAt(at(event.hours.from), at(event.hours.to), zone, 'and')
  })()

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!reply.name) {
      document.getElementById('name')?.focus()
      return setProblem('Enter your name.')
    }
    if (!complete) return setProblem(perDay ? 'Set the hours for every day you picked.' : 'Choose the hours you’re free.')
    setBusy(true)
    setProblem('')
    try {
      const result = await saveReply(event.id, reply, replyToken(event.id))
      if (result.token) saveReplyToken(event.id, result.token)
      setMinecraft(result.reply.minecraft ?? '')
      // Browsers and the server can disagree on what to call a zone; the saved name wins.
      setZone(result.reply.timeZone)
      if (user && event.askMinecraft) setUser({ ...user, minecraft: result.reply.minecraft })
      onSaved(result.reply)
    } catch (error) {
      // A 409 may mean a time was chosen while this page was open.
      if (error instanceof ApiError && error.status === 409) await getEvent(event.id).then(onEvent, () => {})
      setProblem((error as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const label = () => {
    if (busy) return 'Saving…'
    if (saved) return changed ? 'Save changes' : 'Saved'
    return chosen.length ? `Send ${plural(chosen.length, 'day')}` : 'None of these work'
  }

  return (
    <Page title={event.title}>
      <form className="split" onSubmit={submit} onChange={() => setProblem('')} noValidate>
        <div className="intro">
          <Heading event={event} />
          <p className="facts">Lasts {lengthLabel(event.duration)}, some time between {hosting} your time.</p>
          {!user && loginEnabled && !saved && (
            <div className="offer">
              <LoginButton />
              <p className="hint always">Optional. Fills in your name and usual hours, and lets you change your reply from any device.</p>
            </div>
          )}
          <label htmlFor="name">Your name</label>
          <input id="name" value={name} maxLength={LIMITS.name} autoComplete="name" onChange={(e) => setName(e.target.value)} />
          {event.askMinecraft && (
            <>
              <label htmlFor="minecraft">Minecraft Java username <span>(optional)</span></label>
              <input id="minecraft" value={minecraft} maxLength={16} autoComplete="off" autoCapitalize="none" spellCheck={false} onChange={(e) => setMinecraft(e.target.value)} />
            </>
          )}
          <ZoneField id="zone" label="Your time zone" value={zone} onChange={setZone} />
          <HoursFields id="free" value={usual} onChange={setUsual} labels={['Free from', 'Until']} />
          {chosen.length > 1 && !perDay && (
            <button type="button" className="quiet" onClick={() => setPerDay(true)}>Different hours on some days</button>
          )}
          {perDay && chosen.length > 0 && (
            <div className="per-day">
              {chosen.map((day) => (
                <div key={day} role="group" aria-label={shortDay(day)}>
                  <span>{shortDay(day)}</span>
                  <HoursFields
                    id={`on-${day}`}
                    compact
                    labels={['Free from', 'Until']}
                    value={hoursOn(day)}
                    onChange={(next) => setSpecial(new Map(special).set(day, next))}
                  />
                </div>
              ))}
              <button type="button" className="quiet" onClick={() => { setPerDay(false); setSpecial(new Map()) }}>Use the same hours every day</button>
            </div>
          )}
          {missesHosting && <p className="caution" role="status">These hours miss the event. It will be between {hosting} your time.</p>}
        </div>

        <div className="board">
          <div className="toolbar">
            <p>Which days are you free?</p>
            <button
              type="button"
              className="quiet"
              onClick={() => { setDays(chosen.length === offered.length ? new Set() : new Set(offered)); setProblem('') }}
            >
              {chosen.length === offered.length ? 'Clear' : 'Select all'}
            </button>
          </div>
          <DayPicker
            months={[...new Set(offered.map(monthOf))]}
            isOpen={(day) => offeredSet.has(day)}
            value={days}
            onChange={(next) => { setDays(next); setProblem('') }}
          />
          <p className="hint always">Dates are in {zoneName(zone)} time.</p>
        </div>

        <div className="action">
          <Problem>{problem}</Problem>
          <button className="primary" disabled={busy || !changed}>{label()}</button>
          <p className="hint always" role="status">
            {saved && !changed
              ? 'The organizer has your reply. You can change it here until they choose a time.'
              : 'Only the organizer sees your reply.'}
          </p>
        </div>
      </form>
    </Page>
  )
}

function mostCommon(times: Hours[]): PartialHours {
  const counts = new Map<string, number>()
  for (const { from, to } of times) counts.set(`${from}-${to}`, (counts.get(`${from}-${to}`) ?? 0) + 1)
  const [top] = [...counts].sort((a, b) => b[1] - a[1])
  if (!top) return unset
  const [from, to] = top[0].split('-').map(Number)
  return { from: from!, to: to! }
}
