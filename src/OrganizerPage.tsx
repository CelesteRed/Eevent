import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { isDay, monthOf, today, type Day } from '../shared/days.ts'
import { offeredDay, schedule } from '../shared/schedule.ts'
import type { OrganizerView } from '../shared/types.ts'
import { toInstant, toLocal, zoneName } from '../shared/zones.ts'
import { ApiError, deleteEvent, getOrganizer, removeReply, setFinal, updateEvent } from './api.ts'
import { Calendar } from './Calendar.tsx'
import { DayChart } from './DayChart.tsx'
import { EventForm } from './EventForm.tsx'
import { Attendees, Face, FaceRow, Times } from './Faces.tsx'
import { lengthLabel, longDay, longDayAt, nameList, plural, shortDay, shortDayAt, spanAt, timeAt, viewerTimeZone } from './format.ts'
import { downloadCalendarFile } from './ics.ts'
import { useSession } from './session.tsx'
import { forgetEvent, rememberEvent } from './storage.ts'
import { ConfirmButton, CopyButton, LoginButton, navigate, Notice, Page, Problem } from './ui.tsx'

const REFRESH_MS = 10_000
const SHOWN = 6
/** What the date and time boxes hold for an instant. */
const boxes = (start: number, zone: string) => {
  const { day, minutes } = toLocal(start, zone)
  return { date: day, time: new Date(minutes * 60_000).toISOString().slice(11, 16), start }
}

const POST_FAILED = 'Saved, but the bot couldn’t post in Discord. Check that it can send messages in the channel where you ran /event create.'

export function OrganizerPage({ id, organizerKey }: { id: string; organizerKey: string }) {
  const { user, loginEnabled, loaded } = useSession()
  const [event, setEvent] = useState<OrganizerView | null>(null)
  const [picked, setPicked] = useState<{ date: string; time: string; start: number | null } | null>(null)
  const [problem, setProblem] = useState('')
  const [loadError, setLoadError] = useState<ApiError | null>(null)
  const [showAll, setShowAll] = useState(false)
  const [editing, setEditing] = useState(false)
  const last = useRef('')

  const show = useCallback((next: OrganizerView) => {
    // Refreshes that change nothing shouldn't redo the work below.
    const text = JSON.stringify(next)
    if (text === last.current) return
    last.current = text
    setEvent(next)
    if (organizerKey) rememberEvent({ id, key: organizerKey, title: next.title })
  }, [id, organizerKey])

  const load = useCallback(async () => {
    try {
      show(await getOrganizer(id, organizerKey))
      setLoadError(null)
    } catch (error) {
      const { message, status } = error as ApiError
      if (status === 404) forgetEvent(id)
      // A dropped connection shouldn't wipe results that are already on screen.
      if (status === 404 || status === 403) setLoadError(error as ApiError)
      else setProblem(message)
    }
  }, [id, organizerKey, show])

  useEffect(() => {
    void load()
    const refresh = () => document.visibilityState === 'visible' && void load()
    const timer = setInterval(refresh, REFRESH_MS)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [load])

  const plan = useMemo(() => event && schedule(event, event.replies, Date.now()), [event])

  if (loadError) {
    const canLogIn = loadError.status === 403 && loaded && !user && loginEnabled
    return (
      <Notice title="Can’t open this event" action={canLogIn ? <LoginButton /> : undefined}>{loadError.message}</Notice>
    )
  }
  if (!event || !plan) return <Page title="Eevent">{problem ? <Problem>{problem}</Problem> : <p className="loading" role="status">Loading…</p>}</Page>

  const { replies, finalStart, title, timeZone } = event

  if (event.status === 'draft' || editing) {
    const draft = event.status === 'draft'
    return (
      <Page title={title}>
        <EventForm
          heading={draft ? 'Finish setting up' : 'Edit event'}
          lede={draft
            ? `This event was started in ${event.serverName ?? 'Discord'}. Choose the days and hours, and the bot will post it in the channel.`
            : 'Replies are kept. Days you take away stop counting, and people can add any new ones to their reply.'}
          // A draft's days and zone are only placeholders.
          initial={draft ? { ...event, days: [], ...(event.timeZone === 'UTC' && { timeZone: viewerTimeZone() }) } : event}
          action={draft ? 'Publish' : 'Save'}
          onCancel={draft ? undefined : () => setEditing(false)}
          onSubmit={async (setup) => {
            const result = await updateEvent(id, organizerKey, setup)
            show(result.event)
            setPicked(null)
            setEditing(false)
            setProblem(result.announced === 'failed' ? POST_FAILED : '')
            scrollTo(0, 0)
          }}
        />
      </Page>
    )
  }

  const run = async (action: Promise<OrganizerView | { event: OrganizerView; announced: 'sent' | 'failed' | null }>) => {
    try {
      const result = await action
      show('event' in result ? result.event : result)
      setProblem('announced' in result && result.announced === 'failed' ? POST_FAILED : '')
    } catch (error) {
      setProblem((error as Error).message)
    }
  }

  const total = replies.length
  const length = event.duration * 60_000
  const { best, peak, starts } = plan
  const everyone = best.filter((o) => o.free.length === total)
  const openings = everyone.length ? everyone : best
  const rows = showAll ? openings : openings.slice(0, SHOWN)

  /** The best start on a day, whether or not it has passed. */
  const bestOn = (day: Day) => {
    const own = best.find((o) => o.day === day)
    if (own) return own.start
    const options = starts.filter((s) => s.day === day)
    return options.reduce((top, s) => (s.count > top.count ? s : top), options[0]!).start
  }
  const now = Date.now()
  const selected = picked ?? boxes(finalStart ?? best[0]?.start ?? (starts.find((s) => s.start > now) ?? starts[0]!).start, timeZone)
  const { start } = selected
  const offered = start === null ? null : offeredDay(event, start)
  const finalDay = finalStart === null ? null : (offeredDay(event, finalStart) ?? toLocal(finalStart, timeZone).day)
  const passed = start !== null && start <= now
  const free = start === null ? [] : plan.freeAt(start)
  const freeNames = free.map((i) => replies[i]!.name)
  const busyNames = replies.filter((_, i) => !free.includes(i)).map((r) => r.name)
  const pick = (next: number) => setPicked(boxes(next, timeZone))
  const type = (change: { date?: string; time?: string }) => {
    const { date, time } = { ...selected, ...change }
    const [hours, minutes] = time.split(':').map(Number)
    setPicked({ date, time, start: isDay(date) && time ? toInstant(date, hours! * 60 + minutes!, timeZone) : null })
  }
  const guestLink = `${location.origin}/e/${id}`
  const minecraftNames = replies.flatMap((r) => r.minecraft ?? [])

  const outcome = () => {
    if (finalStart) return <><strong>{longDayAt(finalStart, timeZone)}, {timeAt(finalStart, timeZone)}</strong> is the time. Guests see it on the event link.</>
    if (!total) return 'No replies yet. This page updates as they come in.'
    if (total === 1) return best.length
      ? <>1 reply so far. {replies[0]!.name} can make it on {plural(best.length, 'day')}.</>
      : <>1 reply so far. {replies[0]!.name} can’t make any of the times.</>
    if (everyone.length) return <>All {total} people can make it on <strong>{plural(everyone.length, 'day')}</strong>.</>
    if (best.length) return <>No time works for all {total} people. These come closest.</>
    return <>None of the times on offer work for the {total} people who replied.</>
  }

  return (
    <Page title={title}>
      <div className="split organizer">
        <div className="intro">
          <h1>{title}</h1>
          {event.details && <p className="details">{event.details}</p>}
          <p className="outcome" role="status">{outcome()}</p>
          <Attendees replies={replies.filter((r) => r.times.length > 0)} timeZone={timeZone} />

          {!finalStart && total > 0 && best.length > 0 && (
            <ul className="ranking">
              {rows.map((o) => (
                <li key={o.start}>
                  <button type="button" aria-pressed={start !== null && start >= o.start && start <= o.lastStart} onClick={() => pick(o.start)}>
                    <span>{shortDay(o.day)}<small>{spanAt(o.start, o.end, timeZone)}</small></span>
                    <span><FaceRow replies={o.free.map((i) => replies[i]!)} max={4} />{o.free.length} of {total}</span>
                  </button>
                </li>
              ))}
              {openings.length > SHOWN && (
                <li><button type="button" className="quiet" onClick={() => setShowAll(!showAll)}>{showAll ? 'Show fewer' : `Show all ${openings.length}`}</button></li>
              )}
            </ul>
          )}

          <div className="share">
            <label htmlFor="link">Link for guests</label>
            <div className="field">
              <input id="link" readOnly value={guestLink} onFocus={(e) => e.target.select()} />
              <CopyButton text={guestLink}>Copy</CopyButton>
            </div>
            {organizerKey && (
              <p className="hint always">
                Anyone with this page’s link can manage the event. Keep it to get back in from another device.{' '}
                <CopyButton className="quiet" text={`${location.origin}/e/${id}/organizer#${organizerKey}`}>Copy organizer link</CopyButton>
              </p>
            )}
          </div>
          <p className="facts">
            {lengthLabel(event.duration)} long. Times are in {zoneName(timeZone)} time.{' '}
            {!finalStart && <button type="button" className="quiet" onClick={() => setEditing(true)}>Edit event</button>}
          </p>
        </div>

        <div className="board">
          <Calendar
            months={[...new Set([...event.days, ...(finalDay ? [finalDay] : [])].map(monthOf))].sort()}
            onDay={(day) => pick(peak.has(day) ? bestOn(day) : finalStart!)}
            cell={(day) => {
              const count = peak.get(day)
              const chosen = finalDay === day
              if (count === undefined && !chosen) return { open: false }
              const pressed = (offered ?? selected.date) === day
              if (count === undefined) return { open: true, pressed, className: 'result all', label: `${longDay(day)}, chosen` }
              // Once a time is chosen, its day is the only solid one.
              const solid = finalStart ? chosen : total > 0 && count === total
              return {
                open: true,
                pressed,
                className: `result${solid ? ' all' : ''}`,
                heat: total ? (count / total) * 0.4 : 0,
                note: total ? `${count}/${total}` : undefined,
                label: `${longDay(day)}, ${total ? `up to ${count} of ${total} free` : 'no replies'}${chosen ? ', chosen' : ''}`,
              }
            }}
          />
          {total > 0 && (
            <>
              <p className="hint always">
                {finalStart ? 'The solid day is the chosen one.' : 'Numbers show the most people free at one time. Solid means everyone who replied.'}
              </p>
              {start !== null && offered && <DayChart event={event} replies={replies} day={offered} start={start} onStart={pick} />}
            </>
          )}
        </div>

        <div className="action">
          <Problem>{problem}</Problem>
          <div className="detail">
            <h2>{start === null ? 'Enter a date and time' : `${longDayAt(start, timeZone)}, ${timeAt(start, timeZone)}`}</h2>
            {!total && !finalStart && <p className="hint always">Set the time yourself, or wait for replies. Guests can’t reply once it’s set.</p>}
            {total > 0 && start !== null && !offered && <p className="hint always">You didn’t ask guests about this time, so some may be free without having said so.</p>}
            {total > 0 && start !== null && (
              <dl>
                {freeNames.length > 0 && <div><dt>Free</dt><dd>{nameList(freeNames)}</dd></div>}
                {busyNames.length > 0 && <div><dt>Not free</dt><dd>{nameList(busyNames)}</dd></div>}
              </dl>
            )}
          </div>
          <div className="pair">
            <label><b>Date</b><input type="date" value={selected.date} min={today()} onChange={(e) => type({ date: e.target.value })} /></label>
            <label><b>Time</b><input type="time" value={selected.time} onChange={(e) => type({ time: e.target.value })} /></label>
            {finalStart !== null && start === finalStart ? (
              <>
                <button type="button" className="primary" onClick={() => downloadCalendarFile(event, finalStart)}>Add to calendar</button>
                <button type="button" onClick={() => { setPicked(null); void run(setFinal(id, organizerKey, null)) }}>Reopen replies</button>
              </>
            ) : (
              <button type="button" className="primary" disabled={start === null || passed} onClick={() => run(setFinal(id, organizerKey, start))}>
                {start === null ? 'Choose a time' : passed ? 'That time has passed' : `${finalStart ? 'Change to' : 'Choose'} ${shortDayAt(start, timeZone)}`}
              </button>
            )}
          </div>
        </div>

        <section className="people" id="replies">
          {total > 0 && (
            <>
              <div className="toolbar">
                <h2>{plural(total, 'reply', 'replies')}</h2>
                {minecraftNames.length > 0 && (
                  <CopyButton className="quiet" text={minecraftNames.join('\n')}>{`Copy ${plural(minecraftNames.length, 'Minecraft name')}`}</CopyButton>
                )}
              </div>
              <ul>
                {replies.map((reply) => (
                  <li key={reply.id}>
                    <span className="person"><Face reply={reply} /><span>{reply.name}<small>{reply.discord && `@${reply.discord}, `}{zoneName(reply.timeZone)} time</small></span></span>
                    <Times reply={reply} timeZone={timeZone} most={3} />
                    {event.askMinecraft && <span>{reply.minecraft ?? 'Not given'}<small>Minecraft</small></span>}
                    <ConfirmButton confirm="Confirm remove" onConfirm={() => run(removeReply(id, organizerKey, reply.id))}>Remove</ConfirmButton>
                  </li>
                ))}
              </ul>
            </>
          )}
          <ConfirmButton
            confirm="Delete this event and all replies?"
            onConfirm={() => deleteEvent(id, organizerKey).then(() => { forgetEvent(id); navigate('/events') }, (e: Error) => setProblem(e.message))}
          >
            Delete event
          </ConfirmButton>
        </section>
      </div>
    </Page>
  )
}
