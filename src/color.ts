export type Hex = `#${string}`
/** Hue in degrees; saturation and value from 0 to 1. */
export interface Hsv { h: number; s: number; v: number }

type Rgb = [number, number, number]
const toRgb = (hex: Hex): Rgb => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb
const toHex = (rgb: number[]): Hex => `#${rgb.map((c) => Math.round(c).toString(16).padStart(2, '0')).join('')}`

/** Reads what people type or paste: "d97fff", "#D97FFF" or "#abc". */
export function parseHex(text: string): Hex | null {
  const digits = text.trim().replace(/^#/, '').toLowerCase()
  if (/^[0-9a-f]{6}$/.test(digits)) return `#${digits}`
  return /^[0-9a-f]{3}$/.test(digits) ? `#${[...digits].map((d) => d + d).join('')}` : null
}

export function hexToHsv(hex: Hex): Hsv {
  const [r, g, b] = toRgb(hex).map((c) => c / 255) as Rgb
  const max = Math.max(r, g, b)
  const delta = max - Math.min(r, g, b)
  let h = 0
  if (delta) {
    if (max === r) h = ((g - b) / delta + 6) % 6
    else if (max === g) h = (b - r) / delta + 2
    else h = (r - g) / delta + 4
  }
  return { h: h * 60, s: max ? delta / max : 0, v: max }
}

export function hsvToHex({ h, s, v }: Hsv): Hex {
  const channel = (n: number) => {
    const k = (n + h / 60) % 6
    return 255 * v * (1 - s * Math.max(0, Math.min(k, 4 - k, 1)))
  }
  return toHex([channel(5), channel(3), channel(1)])
}

function luminance(hex: Hex): number {
  const [r, g, b] = toRgb(hex).map((c) => {
    const x = c / 255
    return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4
  }) as Rgb
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

export function contrast(a: Hex, b: Hex): number {
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y) as [number, number]
  return (high + 0.05) / (low + 0.05)
}

const mix = (a: Hex, b: Hex, amount: number): Hex => {
  const other = toRgb(b)
  return toHex(toRgb(a).map((c, i) => c + (other[i]! - c) * amount))
}

/** Unpicked days, as in styles.css. */
const TILES = { light: '#f2f2f4', dark: '#26262b' } as const

/**
 * A custom color ready to use as the accent. Almost every color passes through as chosen. One that
 * would vanish against unpicked days, like white in the light theme, is shifted until it shows.
 */
export function accentVars(color: Hex): Record<string, string> {
  const vars: Record<string, string> = {}
  for (const theme of ['light', 'dark'] as const) {
    let shown = color
    for (let step = 0.05; contrast(shown, TILES[theme]) < 1.5; step += 0.05) {
      shown = mix(color, theme === 'light' ? '#000000' : '#ffffff', step)
    }
    vars[`--custom-${theme}`] = shown
    // Whichever is clearer. The better of the two is always at least 4.5:1.
    vars[`--on-custom-${theme}`] = contrast(shown, '#ffffff') >= contrast(shown, '#000000') ? '#ffffff' : '#000000'
  }
  return vars
}
