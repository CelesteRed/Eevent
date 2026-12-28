import { useMemo, useState, type PointerEvent } from 'react'
import type { Day } from '../shared/days.ts'
import { dayChart } from '../shared/schedule.ts'
import { STEP, type EventSetup, type Reply } from '../shared/types.ts'
import { toLocal, zoneName } from '../shared/zones.ts'
import { hourMark, nameList, plural, shortDayAt, timeAt } from './format.ts'

interface Props {
  event: EventSetup
  replies: Reply[]
  day: Day
  /** The start being looked at. */
  start: number
  onStart: (start: number) => void
}

/**
 * One day of hosting hours. The bars on top count everyone; below, each time zone gets a strip
 * marked with its own clock, so a good hour for the group can be seen to be 3 AM for someone.
 */
export function DayChart({ event, replies, day, start, onStart }: Props) {
  const chart = useMemo(() => dayChart(event, replies, day), [event, replies, day])
  const [hovered, setHovered] = useState<number | null>(null)
  const { columns, free, rows } = chart
  const total = replies.length
  const width = event.duration / STEP
  const lastStart = columns.length - width

  const columnUnder = (e: PointerEvent<HTMLElement>) => {
    const box = e.currentTarget.getBoundingClientRect()
    return Math.min(columns.length - 1, Math.max(0, Math.floor(((e.clientX - box.left) / box.width) * columns.length)))
  }
  const plot = {
    onPointerMove: (e: PointerEvent<HTMLElement>) => setHovered(columnUnder(e)),
    onPointerLeave: () => setHovered(null),
    onPointerUp: (e: PointerEvent<HTMLElement>) => onStart(columns[Math.min(columnUnder(e), lastStart)]!),
  }
  const template = { gridTemplateColumns: `repeat(${columns.length}, minmax(0, 1fr))` }
  // A typed time can sit between columns.
  const at = (start - columns[0]!) / (STEP * 60_000)
  const frame = at >= 0 && at <= lastStart && (
    <span className="frame" style={{ left: `${(at / columns.length) * 100}%`, width: `${(width / columns.length) * 100}%` }} />
  )

  const marks = (zone: string) =>
    columns.flatMap((instant, i) => {
      const { minutes } = toLocal(instant, zone)
      // A label starting in the last few columns would run past the end of the strip.
      if (minutes % 180 >= STEP || i > columns.length * 0.92) return []
      return [{ i, text: minutes < STEP ? shortDayAt(instant, zone).split(',')[0]! : hourMark(minutes - (minutes % 60)) }]
    })

  const readout = () => {
    if (hovered === null) return 'Pick a time on the chart to compare it.'
    const people = free[hovered]!
    const when = `${timeAt(columns[hovered]!, event.timeZone)}: ${people.length} of ${total} free`
    if (!people.length || people.length === total) return when
    const missing = replies.filter((_, i) => !people.includes(i)).map((r) => r.name)
    return missing.length <= 4 ? `${when}, not ${nameList(missing)}` : when
  }

  return (
    <figure className="day-chart">
      <figcaption>
        <h2>Who’s free by time zone</h2>
        <p className="hint always">{readout()}</p>
      </figcaption>
      <div className="lane">
        <div className="who"><strong>Everyone</strong><span>{plural(total, 'person', 'people')}</span></div>
        <div className="plot bars" style={template} {...plot}>
          {free.map((people, i) => (
            <span key={i} className={people.length === total ? 'bar full' : 'bar'} style={{ height: `${(people.length / total) * 100}%` }} />
          ))}
          {frame}
        </div>
        <div className="then" />
      </div>
      {rows.map((row) => (
        <div className="lane" key={row.zones.join()}>
          <div className="who">
            <strong>{nameZones(row.zones)}</strong>
            <span title={row.people.map((i) => replies[i]!.name).join(', ')}>
              {row.people.length <= 2 ? nameList(row.people.map((i) => replies[i]!.name)) : plural(row.people.length, 'person', 'people')}
            </span>
          </div>
          <div className="plot strip" style={template} {...plot}>
            {row.free.map((count, i) => {
              const share = count / row.people.length
              return <span key={i} className={share === 1 ? 'cell full' : 'cell'} style={{ '--heat': `${share * 60}%` } as object} />
            })}
            {frame}
          </div>
          <div className="then">{timeAt(start, row.zones[0]!)}<span>{shortDayAt(start, row.zones[0]!).split(',')[0]}</span></div>
          <div className="marks" style={template} aria-hidden="true">
            {marks(row.zones[0]!).map(({ i, text }) => <span key={i} style={{ gridColumn: `${i + 1} / span 1` }}>{text}</span>)}
          </div>
        </div>
      ))}
    </figure>
  )
}

const nameZones = (zones: string[]) =>
  zones.length <= 2 ? zones.map((zone) => zoneName(zone).replaceAll(' ', '\u00a0')).join(', ') : `${zoneName(zones[0]!)} and ${zones.length - 1} more`
