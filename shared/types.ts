import type { Day } from './days.ts'

export const LIMITS = {
  title: 100,
  details: 1000,
  name: 60,
  days: 180,
  responses: 500,
} as const

/** Event lengths on offer, in minutes. */
export const DURATIONS = [30, 60, 90, 120, 180, 240, 300, 360]
export const STEP = 30

/**
 * Minutes after local midnight. `to` is always later than `from`, so it passes 1440 when
 * the span runs into the next day: 8 PM to 2 AM is { from: 1200, to: 1560 }.
 */
export interface Hours {
  from: number
  to: number
}

export interface DayHours extends Hours {
  day: Day
}

/** Everything the organizer fills in. */
export interface EventSetup {
  title: string
  details: string
  timeZone: string
  /** Days on offer, in the organizer's time zone. */
  days: Day[]
  /** The part of those days the organizer can host. */
  hours: Hours
  duration: number
  askMinecraft: boolean
}

/** What anyone with the guest link can see. Never includes who answered. */
export interface EventView extends EventSetup {
  id: string
  /** Drafts come from /event create in Discord and wait for the organizer to finish them. */
  status: 'draft' | 'open'
  serverName: string | null
  /** The chosen start, in epoch milliseconds. */
  finalStart: number | null
}

export interface ReplyInput {
  name: string
  timeZone: string
  /** When the guest is free, on their own calendar and clock. */
  times: DayHours[]
  minecraft: string | null
}

export interface Reply extends ReplyInput {
  id: string
  /** Discord handle, for guests who replied while logged in or through the bot. */
  discord: string | null
  /** Discord picture, for the same people. */
  avatar: string | null
}

/** What the organizer can see. */
export interface OrganizerView extends EventView {
  replies: Reply[]
}

export const THEMES = ['system', 'light', 'dark'] as const
export const ACCENTS = ['red', 'blue', 'green', 'purple'] as const
export type Theme = (typeof THEMES)[number]
/** One of the named colors, or any color as '#rrggbb'. */
export type Accent = (typeof ACCENTS)[number] | `#${string}`

export interface Usual extends Hours {
  /** 0 = Sunday */
  weekdays: number[]
}

export interface Profile {
  id: string
  name: string
  username: string
  avatar: string | null
  theme: Theme
  accent: Accent
  timeZone: string | null
  minecraft: string | null
  usual: Usual | null
}

export interface Session {
  user: Profile | null
  /** Servers with the bot in them where this person can create events. */
  servers: { id: string; name: string }[]
  loginEnabled: boolean
  inviteUrl: string | null
}

export interface EventSummary {
  id: string
  title: string
  status: 'draft' | 'open'
  finalStart: number | null
  serverName: string | null
  organizer: boolean
  replied: boolean
}
