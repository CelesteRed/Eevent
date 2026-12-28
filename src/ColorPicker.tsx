import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { hexToHsv, hsvToHex, parseHex, type Hex, type Hsv } from './color.ts'

const PRESETS: { name: string; color: Hex }[] = [
  { name: 'Yellow', color: '#e5b830' },
  { name: 'Slate', color: '#364648' },
  { name: 'Pink', color: '#e832b8' },
  { name: 'Blue', color: '#3260e8' },
  { name: 'Green', color: '#32e85f' },
]

/** Only Chromium browsers can pick a color from the screen; elsewhere the button isn't shown. */
interface EyeDropper { open: () => Promise<{ sRGBHex: string }> }
const EyeDropperApi = (window as { EyeDropper?: new () => EyeDropper }).EyeDropper

const clamp = (value: number) => Math.min(1, Math.max(0, value))
const percent = (value: number) => `${Math.round(value * 100)}%`

export function ColorPicker({ value, onChange, onClose }: { value: Hex; onChange: (color: Hex) => void; onClose: () => void }) {
  // Kept as hue, saturation and brightness: a hex code forgets the hue once the color is gray or black.
  const [hsv, setHsv] = useState<Hsv>(() => hexToHsv(value))
  const [typed, setTyped] = useState(value.slice(1))
  const panel = useRef<HTMLDivElement>(null)

  useEffect(() => panel.current?.scrollIntoView({ block: 'nearest' }), [])

  useEffect(() => {
    const outside = (event: globalThis.PointerEvent) => {
      const target = event.target as Element
      if (!panel.current?.contains(target) && !target.closest('[data-accent="custom"].card')) onClose()
    }
    const escape = (event: globalThis.KeyboardEvent) => event.key === 'Escape' && onClose()
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('keydown', escape)
    }
  }, [onClose])

  const move = (next: Hsv) => {
    const hex = hsvToHex(next)
    setHsv(next)
    setTyped(hex.slice(1))
    onChange(hex)
  }
  const choose = (hex: Hex) => {
    const next = hexToHsv(hex)
    setHsv(next.s ? next : { ...next, h: hsv.h })
    onChange(hex)
  }

  const drag = (event: PointerEvent<HTMLDivElement>) => {
    if (event.type === 'pointerdown') event.currentTarget.setPointerCapture(event.pointerId)
    else if (!event.currentTarget.hasPointerCapture(event.pointerId)) return
    const box = event.currentTarget.getBoundingClientRect()
    move({ ...hsv, s: clamp((event.clientX - box.left) / box.width), v: 1 - clamp((event.clientY - box.top) / box.height) })
  }
  const nudge = (event: KeyboardEvent) => {
    const step = event.shiftKey ? 0.1 : 0.01
    const by = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] }[event.key]
    if (!by) return
    event.preventDefault()
    move({ ...hsv, s: clamp(hsv.s + by[0]!), v: clamp(hsv.v + by[1]!) })
  }

  return (
    <div className="picker" ref={panel} role="group" aria-label="Custom color">
      <div
        className="shade"
        role="slider"
        tabIndex={0}
        aria-label="Saturation and brightness"
        aria-valuenow={Math.round(hsv.s * 100)}
        aria-valuetext={`Saturation ${percent(hsv.s)}, brightness ${percent(hsv.v)}`}
        style={{ backgroundColor: `hsl(${hsv.h} 100% 50%)` }}
        onPointerDown={drag}
        onPointerMove={drag}
        onKeyDown={nudge}
      >
        <span style={{ left: percent(hsv.s), top: percent(1 - hsv.v), background: hsvToHex(hsv) }} />
      </div>
      <input
        className="hue" type="range" min="0" max="359" aria-label="Hue"
        value={Math.round(hsv.h)} onChange={(e) => move({ ...hsv, h: Number(e.target.value) })}
      />
      <div className="hex">
        <span aria-hidden="true">#</span>
        <input
          aria-label="Hex color" value={typed} maxLength={7} autoComplete="off" autoCapitalize="none" spellCheck={false}
          onChange={(e) => {
            const hex = parseHex(e.target.value)
            setTyped(e.target.value.replace(/^\s*#/, ''))
            // Three digits may be the start of six, so they count once the box is left.
            if (hex && e.target.value.replace('#', '').trim().length === 6) choose(hex)
          }}
          onBlur={() => {
            const hex = parseHex(typed)
            if (hex && hex !== value) choose(hex)
            setTyped((hex ?? value).slice(1))
          }}
        />
        {EyeDropperApi && (
          <button
            type="button" aria-label="Pick a color from the screen"
            onClick={() => new EyeDropperApi().open().then(
              ({ sRGBHex }) => { const hex = parseHex(sRGBHex); if (hex) { choose(hex); setTyped(hex.slice(1)) } },
              () => {}, // They pressed Escape.
            )}
          >
            <svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true">
              <path d="M16.9 3.1a2.4 2.4 0 0 0-3.4 0l-2.2 2.2-.7-.7a.9.9 0 0 0-1.3 1.3l4.8 4.8a.9.9 0 0 0 1.3-1.3l-.7-.7 2.2-2.2a2.4 2.4 0 0 0 0-3.4zM9.6 7.4l-5.5 5.5c-.4.4-.6.9-.6 1.4v.9l-.9 1.3.9.9 1.3-.9h.9c.5 0 1-.2 1.4-.6l5.5-5.5z" fill="currentColor" />
            </svg>
          </button>
        )}
      </div>
      <div className="presets">
        {PRESETS.map(({ name, color }) => (
          <button
            key={color} type="button" aria-label={name} aria-pressed={value === color} style={{ background: color }}
            onClick={() => { choose(color); setTyped(color.slice(1)) }}
          />
        ))}
      </div>
    </div>
  )
}
