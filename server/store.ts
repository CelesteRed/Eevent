import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import { LIMITS, type EventSetup, type EventView, type OrganizerView, type Profile, type Reply, type ReplyInput } from '../shared/types.ts'
import { UserError, type Preferences } from './parse.ts'

const newId = () => randomBytes(8).toString('base64url')
export const newSecret = () => randomBytes(24).toString('base64url')
const hash = (secret: string) => createHash('sha256').update(secret).digest('hex')
const nameKey = (name: string) => name.normalize('NFKC').toLocaleLowerCase('en')

const SESSION_MS = 30 * 86_400_000

interface EventRow {
  id: string
  key_hash: string
  status: 'draft' | 'open'
  title: string
  details: string
  time_zone: string
  days: string
  hours: string
  duration: number
  ask_minecraft: number
  final_start: number | null
  owner_id: string | null
  guild_id: string | null
  guild_name: string | null
  channel_id: string | null
}
interface ReplyRow {
  id: string
  user_id: string | null
  avatar: string | null
  name: string
  time_zone: string
  times: string
  minecraft: string | null
  profile_minecraft: string | null
  username: string | null
}
interface UserRow {
  id: string
  name: string
  username: string
  avatar: string | null
  guilds: string
  theme: Profile['theme']
  accent: Profile['accent']
  time_zone: string | null
  minecraft: string | null
  usual: string | null
}

/** An event plus the parts guests never see. */
export interface StoredEvent extends EventView {
  keyHash: string
  ownerId: string | null
  guildId: string | null
  channelId: string | null
}

export interface DiscordUser {
  id: string
  name: string
  username: string
  avatar: string | null
}

/** Who is asking: a logged-in account, a browser's reply token, or both. */
export interface Asker {
  userId?: string | null
  token?: string | null
}

const toEvent = (row: EventRow): StoredEvent => ({
  id: row.id,
  status: row.status,
  title: row.title,
  details: row.details,
  timeZone: row.time_zone,
  days: JSON.parse(row.days),
  hours: JSON.parse(row.hours),
  duration: row.duration,
  askMinecraft: row.ask_minecraft === 1,
  finalStart: row.final_start,
  serverName: row.guild_name,
  keyHash: row.key_hash,
  ownerId: row.owner_id,
  guildId: row.guild_id,
  channelId: row.channel_id,
})

function discordPicture(id: string | null, avatar: string | null): string | null {
  if (!id || !/^\d+$/.test(id)) return null
  if (avatar) return `https://cdn.discordapp.com/avatars/${id}/${avatar}.png?size=128`
  return `https://cdn.discordapp.com/embed/avatars/${(BigInt(id) >> 22n) % 6n}.png`
}

const toReply = (row: ReplyRow): Reply => ({
  id: row.id,
  name: row.name,
  timeZone: row.time_zone,
  times: JSON.parse(row.times),
  // An account's current username wins, so a later rename reaches the organizer's list.
  minecraft: row.profile_minecraft ?? row.minecraft,
  discord: row.username,
  avatar: discordPicture(row.user_id, row.avatar),
})

export const guestView = ({ keyHash: _k, ownerId: _o, guildId: _g, channelId: _c, ...view }: StoredEvent): EventView => view

export type Store = ReturnType<typeof createStore>

export function createStore(db: DatabaseSync) {
  const REPLY = `SELECT r.id, r.user_id, r.name, r.time_zone, r.times, r.minecraft, u.minecraft AS profile_minecraft, u.username, u.avatar
    FROM replies r LEFT JOIN users u ON u.id = r.user_id`

  const store = {
    // Events

    createEvent(
      setup: EventSetup,
      by: { ownerId?: string | null; guildId?: string | null; guildName?: string | null; channelId?: string | null } = {},
      status: 'draft' | 'open' = 'open',
    ): { id: string; key: string } {
      const id = newId()
      const key = newSecret()
      db.prepare(
        `INSERT INTO events (id, key_hash, status, title, details, time_zone, days, hours, duration, ask_minecraft, owner_id, guild_id, guild_name, channel_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        id, hash(key), status, setup.title, setup.details, setup.timeZone, JSON.stringify(setup.days), JSON.stringify(setup.hours),
        setup.duration, Number(setup.askMinecraft), by.ownerId ?? null, by.guildId ?? null, by.guildName ?? null, by.channelId ?? null,
      )
      return { id, key }
    },

    event(id: string): StoredEvent {
      const row = db.prepare('SELECT * FROM events WHERE id = ?').get(id) as EventRow | undefined
      if (!row) throw new UserError(404, 'This event doesn’t exist or was deleted.')
      return toEvent(row)
    },

    keyMatches: (event: StoredEvent, key: string) =>
      timingSafeEqual(Buffer.from(hash(key)), Buffer.from(event.keyHash)),

    /** Saves the organizer's changes. Finishing a draft opens it for replies. */
    updateEvent(event: StoredEvent, setup: EventSetup): StoredEvent {
      if (event.finalStart) throw new UserError(409, 'Reopen replies before you edit the event.')
      db.prepare(
        `UPDATE events SET status = 'open', title = ?, details = ?, time_zone = ?, days = ?, hours = ?, duration = ?, ask_minecraft = ? WHERE id = ?`,
      ).run(
        setup.title, setup.details, setup.timeZone, JSON.stringify(setup.days), JSON.stringify(setup.hours),
        setup.duration, Number(setup.askMinecraft), event.id,
      )
      return store.event(event.id)
    },

    setFinal(event: StoredEvent, start: number | null): StoredEvent {
      db.prepare('UPDATE events SET final_start = ? WHERE id = ?').run(start, event.id)
      return store.event(event.id)
    },

    deleteEvent: (id: string) => void db.prepare('DELETE FROM events WHERE id = ?').run(id),

    guildEvents: (guildId: string): StoredEvent[] =>
      (db.prepare('SELECT * FROM events WHERE guild_id = ? ORDER BY rowid DESC LIMIT 200').all(guildId) as unknown as EventRow[]).map(toEvent),

    ownedEvents: (userId: string): StoredEvent[] =>
      (db.prepare('SELECT * FROM events WHERE owner_id = ? ORDER BY rowid DESC LIMIT 200').all(userId) as unknown as EventRow[]).map(toEvent),

    repliedEvents: (userId: string): StoredEvent[] =>
      (
        db.prepare('SELECT e.* FROM events e JOIN replies r ON r.event_id = e.id WHERE r.user_id = ? ORDER BY e.rowid DESC LIMIT 200')
          .all(userId) as unknown as EventRow[]
      ).map(toEvent),

    // Replies

    replies: (eventId: string): Reply[] =>
      (db.prepare(`${REPLY} WHERE r.event_id = ? ORDER BY r.rowid`).all(eventId) as unknown as ReplyRow[]).map(toReply),

    /** Minecraft names on people's accounts are only shown to organizers who asked for them. */
    organizerView: (event: StoredEvent): OrganizerView => ({
      ...guestView(event),
      replies: store.replies(event.id).map((reply) => (event.askMinecraft ? reply : { ...reply, minecraft: null })),
    }),

    /** The Minecraft name behind a reply. Reply ids can't be guessed, and only the organizer gets them. */
    minecraftName(replyId: string): string | null {
      const row = db.prepare(
        `SELECT COALESCE(u.minecraft, r.minecraft) AS name FROM replies r
         JOIN events e ON e.id = r.event_id LEFT JOIN users u ON u.id = r.user_id WHERE r.id = ? AND e.ask_minecraft = 1`,
      ).get(replyId) as { name: string | null } | undefined
      return row?.name ?? null
    },

    /** The account's own reply, or failing that one this browser sent before logging in. */
    findReply(eventId: string, { userId, token }: Asker): Reply | null {
      const byUser = userId && db.prepare(`${REPLY} WHERE r.event_id = ? AND r.user_id = ?`).get(eventId, userId)
      const row = byUser || (token &&
        db.prepare(`${REPLY} WHERE r.event_id = ? AND r.token_hash = ? AND r.user_id IS NULL`).get(eventId, hash(token)))
      return row ? toReply(row as unknown as ReplyRow) : null
    },

    /** Adds or replaces the asker's reply. Returns a token when a guest without an account sends their first one. */
    saveReply(event: StoredEvent, input: ReplyInput, asker: Asker): { token: string | null } {
      if (event.status === 'draft') throw new UserError(409, 'The organizer hasn’t finished setting up this event.')
      if (event.finalStart) throw new UserError(409, 'The organizer has already chosen a time.')
      const own = store.findReply(event.id, asker)
      const key = nameKey(input.name)
      const taken = db.prepare('SELECT 1 FROM replies WHERE event_id = ? AND name_key = ? AND id <> ?').get(event.id, key, own?.id ?? '')
      if (taken) throw new UserError(409, 'Someone already replied with that name. Add a last name or initial.')

      const userId = asker.userId ?? null
      const values = [input.name, key, input.timeZone, JSON.stringify(input.times), input.minecraft]
      if (own) {
        db.prepare('UPDATE replies SET name = ?, name_key = ?, time_zone = ?, times = ?, minecraft = ?, user_id = COALESCE(?, user_id) WHERE id = ?')
          .run(...values, userId, own.id)
        return { token: null }
      }
      const { total } = db.prepare('SELECT COUNT(*) AS total FROM replies WHERE event_id = ?').get(event.id) as { total: number }
      if (total >= LIMITS.responses) throw new UserError(409, 'This event has reached its reply limit.')
      const token = userId ? null : newSecret()
      db.prepare('INSERT INTO replies (name, name_key, time_zone, times, minecraft, id, event_id, user_id, token_hash) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .run(...values, newId(), event.id, userId, token && hash(token))
      return { token }
    },

    removeReply: (eventId: string, replyId: string) =>
      void db.prepare('DELETE FROM replies WHERE id = ? AND event_id = ?').run(replyId, eventId),

    /** A name nobody else in the event is using. Discord display names aren't unique. */
    freeName(eventId: string, user: DiscordUser): string {
      const name = user.name.slice(0, LIMITS.name)
      const taken = db.prepare('SELECT user_id FROM replies WHERE event_id = ? AND name_key = ?').get(eventId, nameKey(name)) as
        | { user_id: string | null }
        | undefined
      return !taken || taken.user_id === user.id ? name : `${user.name.slice(0, 24)} (${user.username})`
    },

    // People

    saveUser(user: DiscordUser, guilds?: string[]) {
      db.prepare(
        `INSERT INTO users (id, name, username, avatar, guilds) VALUES (?, ?, ?, ?, COALESCE(?, '[]'))
         ON CONFLICT (id) DO UPDATE SET name = excluded.name, username = excluded.username, avatar = excluded.avatar, guilds = COALESCE(?, guilds)`,
      ).run(user.id, user.name, user.username, user.avatar, guilds ? JSON.stringify(guilds) : null, guilds ? JSON.stringify(guilds) : null)
    },

    profile(id: string): Profile | null {
      const row = db.prepare('SELECT * FROM users WHERE id = ?').get(id) as UserRow | undefined
      if (!row) return null
      const { guilds: _, time_zone, usual, ...rest } = row
      return { ...rest, timeZone: time_zone, usual: usual ? JSON.parse(usual) : null }
    },

    guildIds(id: string): string[] {
      const row = db.prepare('SELECT guilds FROM users WHERE id = ?').get(id) as { guilds: string } | undefined
      return row ? JSON.parse(row.guilds) : []
    },

    savePreferences(id: string, changes: Preferences) {
      const next = { ...store.profile(id)!, ...changes }
      db.prepare('UPDATE users SET theme = ?, accent = ?, time_zone = ?, minecraft = ?, usual = ? WHERE id = ?')
        .run(next.theme, next.accent, next.timeZone, next.minecraft, next.usual && JSON.stringify(next.usual), id)
    },

    /** Removes the profile, sessions and replies. Events they made stay up for their guests. */
    deleteUser(id: string) {
      db.prepare('UPDATE events SET owner_id = NULL WHERE owner_id = ?').run(id)
      db.prepare('DELETE FROM users WHERE id = ?').run(id)
    },

    startSession(userId: string): string {
      const token = newSecret()
      db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(Date.now())
      db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)').run(hash(token), userId, Date.now() + SESSION_MS)
      return token
    },

    sessionUser(token: string | undefined): string | null {
      if (!token) return null
      const row = db.prepare('SELECT user_id FROM sessions WHERE token_hash = ? AND expires_at > ?').get(hash(token), Date.now()) as
        | { user_id: string }
        | undefined
      return row?.user_id ?? null
    },

    endSession: (token: string) => void db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hash(token)),
  }
  return store
}
