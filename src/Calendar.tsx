import { useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import { addDays, dayRange, daysInMonth, weekday, type Day, type Month } from '../shared/days.ts'
import { longDay, monthName, weekdayLong, weekdayShort, weekStart } from './format.ts'

export interface Cell {
  open: boolean
  pressed?: boolean
  className?: string
  /** Second line in the cell. */
  note?: ReactNode
  label?: string
  /** 0 to 1, for shaded calendars. */
  heat?: number
}

interface Props {
  months: Month[]
  cell: (day: Day) => Cell
  onDay: (day: Day, extend: boolean) => void
  onPointerDown?: (event: PointerEvent, day: Day) => void
  /** Makes weekday headings into buttons covering that column of the month. */
  onColumn?: (days: Day[]) => void
}

const columns = Array.from({ length: 7 }, (_, i) => (i + weekStart) % 7)
const columnOf = (day: Day) => (weekday(day) - weekStart + 7) % 7
const STEPS: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }

export function Calendar({ months, cell, onDay, onPointerDown, onColumn }: Props) {
  const root = useRef<HTMLDivElement>(null)
  const [focused, setFocused] = useState<Day | null>(null)

  const open = months.flatMap(daysInMonth).filter((day) => cell(day).open)
  // One day is in the tab order; arrow keys reach the rest.
  const tabStop = focused && open.includes(focused) ? focused : open[0]

  const onKeyDown = (event: KeyboardEvent, day: Day) => {
    const step = STEPS[event.key]
    if (!step || !open.length) return
    event.preventDefault()
    let next = addDays(day, step)
    while (next >= open[0]! && next <= open.at(-1)! && !open.includes(next)) next = addDays(next, step)
    root.current?.querySelector<HTMLElement>(`button[data-day="${next}"]`)?.focus()
  }

  return (
    <div className="calendar" ref={root}>
      {months.map((month) => {
        const days = daysInMonth(month)
        return (
          <section key={month} className="month" aria-label={monthName(month)}>
            <h2>{monthName(month)}</h2>
            <div className="grid">
              {columns.map((column) => {
                const inColumn = days.filter((day) => weekday(day) === column && cell(day).open)
                return onColumn && inColumn.length > 0 ? (
                  <button
                    key={column}
                    type="button"
                    className="weekday"
                    aria-label={`Every ${weekdayLong[column]} in ${monthName(month)}`}
                    onClick={() => onColumn(inColumn)}
                  >
                    {weekdayShort[column]}
                  </button>
                ) : (
                  <span key={column} className="weekday">{weekdayShort[column]}</span>
                )
              })}
              {days.map((day, index) => {
                const info = cell(day)
                const column = columnOf(day)
                const style: CSSProperties & Record<'--heat', string> = {
                  '--heat': `${Math.round((info.heat ?? 0) * 100)}%`,
                  ...(index === 0 && { gridColumnStart: column + 1 }),
                }
                const number = Number(day.slice(8))
                if (!info.open) return <span key={day} className="day closed" style={style}>{number}</span>
                const neighbour = (offset: number) => {
                  const other = days[index + offset]
                  return Boolean(info.pressed && other && cell(other).pressed)
                }
                return (
                  <button
                    key={day}
                    type="button"
                    data-day={day}
                    className={`day ${info.className ?? ''}`}
                    data-before={(column > 0 && neighbour(-1)) || undefined}
                    data-after={(column < 6 && neighbour(1)) || undefined}
                    style={style}
                    aria-pressed={info.pressed ?? false}
                    aria-label={info.label ?? longDay(day)}
                    tabIndex={day === tabStop ? 0 : -1}
                    onFocus={() => setFocused(day)}
                    onKeyDown={(event) => onKeyDown(event, day)}
                    onPointerDown={onPointerDown && ((event) => onPointerDown(event, day))}
                    onClick={(event) => onDay(day, event.shiftKey)}
                  >
                    <span>{number}</span>
                    {info.note != null && <small>{info.note}</small>}
                  </button>
                )
              })}
            </div>
          </section>
        )
      })}
    </div>
  )
}

interface PickerProps {
  months: Month[]
  isOpen: (day: Day) => boolean
  value: ReadonlySet<Day>
  onChange: (next: Set<Day>) => void
}

/** Click a day, drag across a range, shift-click to extend, or click a weekday for its column. */
export function DayPicker({ months, isOpen, value, onChange }: PickerProps) {
  const last = useRef<{ day: Day; add: boolean } | null>(null)
  const byPointer = useRef(false)

  const apply = (base: ReadonlySet<Day>, days: Day[], add: boolean) => {
    const next = new Set(base)
    for (const day of days) if (isOpen(day)) add ? next.add(day) : next.delete(day)
    onChange(next)
  }

  const press = (day: Day, extend: boolean) => {
    if (extend && last.current) return apply(value, dayRange(last.current.day, day), last.current.add)
    const add = !value.has(day)
    last.current = { day, add }
    apply(value, [day], add)
  }

  // Dragging is for mouse and pen. On touch the same gesture scrolls the page, so taps toggle.
  const startDrag = (event: PointerEvent, day: Day) => {
    if (event.pointerType === 'touch' || event.button !== 0) return
    byPointer.current = true
    press(day, event.shiftKey)
    const base = new Set(value)
    const add = last.current!.add
    let current = day

    const move = (e: globalThis.PointerEvent) => {
      const under = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('button[data-day]')?.dataset.day
      if (event.shiftKey || !under || under === current) return
      current = under
      apply(base, dayRange(day, under), add)
    }
    const stop = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', stop)
      window.removeEventListener('pointercancel', stop)
      // The click that follows this pointerup was already handled.
      setTimeout(() => (byPointer.current = false))
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', stop)
    window.addEventListener('pointercancel', stop)
  }

  return (
    <Calendar
      months={months}
      cell={(day) => ({ open: isOpen(day), pressed: value.has(day), className: 'pick' })}
      onPointerDown={startDrag}
      onDay={(day, extend) => {
        if (!byPointer.current) press(day, extend)
      }}
      onColumn={(days) => apply(value, days, !days.every((day) => value.has(day)))}
    />
  )
}
