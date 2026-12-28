import { useEffect, useState } from 'react'
import type { EventSummary } from '../shared/types.ts'
import { getMyEvents } from './api.ts'
import { shortDayAt, timeAt, viewerTimeZone } from './format.ts'
import { useSession } from './session.tsx'
import { ownEvents } from './storage.ts'
import { LoginButton, Page, Problem } from './ui.tsx'

export function EventsPage() {
  const { user, loaded, loginEnabled, inviteUrl } = useSession()
  const [events, setEvents] = useState<EventSummary[] | null>(null)
  const [problem, setProblem] = useState('')
  const [local] = useState(ownEvents)

  useEffect(() => {
    if (!loaded) return
    if (!user) return setEvents([])
    getMyEvents().then(setEvents, (error: Error) => { setProblem(error.message); setEvents([]) })
  }, [loaded, user])

  const known = new Set(events?.map((e) => e.id))
  const here = local.filter((e) => !known.has(e.id))
  const organizing = events?.filter((e) => e.organizer) ?? []
  const replied = events?.filter((e) => !e.organizer && e.replied) ?? []
  const open = events?.filter((e) => !e.organizer && !e.replied) ?? []
  const none = events && !organizing.length && !replied.length && !open.length && !here.length

  return (
    <Page title="Your events">
      <div className="column">
        <h1>Your events</h1>
        <Problem>{problem}</Problem>
        {!events && <p className="loading" role="status">Loading…</p>}
        {loaded && !user && loginEnabled && (
          <div className="offer">
            <p>Log in to see your Discord servers’ events and reach yours from any device.</p>
            <LoginButton />
          </div>
        )}
        {organizing.length > 0 && <EventList title="You organize" events={organizing} />}
        {replied.length > 0 && <EventList title="You replied" events={replied} />}
        {open.length > 0 && <EventList title="In your servers" events={open} />}
        {here.length > 0 && (
          <section>
            <h2>Made in this browser</h2>
            <ul className="events">
              {here.map((e) => <li key={e.id}><a href={`/e/${e.id}/organizer#${e.key}`}><span>{e.title}</span></a></li>)}
            </ul>
          </section>
        )}
        {none && <p className="lede">No events yet.</p>}
        {events && (
          <div className="pair">
            <a className="button" href="/">Create an event</a>
            {inviteUrl && <a className="button plain" href={inviteUrl} target="_blank" rel="noreferrer">Add the bot to a server</a>}
          </div>
        )}
      </div>
    </Page>
  )
}

function EventList({ title, events }: { title: string; events: EventSummary[] }) {
  const zone = viewerTimeZone()
  const status = (e: EventSummary) => {
    if (e.status === 'draft') return 'Needs setup'
    if (e.finalStart) return `${shortDayAt(e.finalStart, zone)}, ${timeAt(e.finalStart, zone)}`
    return e.organizer || e.replied ? 'Collecting times' : 'Not answered'
  }
  return (
    <section>
      <h2>{title}</h2>
      <ul className="events">
        {events.map((e) => (
          <li key={e.id}>
            <a href={`/e/${e.id}${e.organizer ? '/organizer' : ''}`}>
              <span>{e.title}{e.serverName && <small>{e.serverName}</small>}</span>
              <span>{status(e)}</span>
            </a>
          </li>
        ))}
      </ul>
    </section>
  )
}
