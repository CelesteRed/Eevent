import { createApp, type AppOptions } from '../server/app.ts'
import type { Config } from '../server/config.ts'
import { openDatabase } from '../server/db.ts'
import { createStore } from '../server/store.ts'
import { addDays, today, weekday, type Day } from '../shared/days.ts'

export const NY = 'America/New_York'
/** A Saturday at least ten days out, and the two days after it. */
export const [sat, sun, mon] = (() => {
  let day = addDays(today(), 10)
  while (weekday(day) !== 6) day = addDays(day, 1)
  return [day, addDays(day, 1), addDays(day, 2)] as [Day, Day, Day]
})()

export const setup = {
  title: 'Launch call', details: '', timeZone: NY, days: [sat, sun, mon],
  hours: { from: 540, to: 1380 }, duration: 60, askMinecraft: true,
}
export const evening = (day: Day) => ({ day, from: 1080, to: 1320 })

const config: Config = {
  port: 0, host: undefined, databasePath: ':memory:', publicUrl: 'https://eevent.test', clientId: 'id', clientSecret: 'secret', botToken: null,
}

export function harness(options: Partial<Pick<AppOptions, 'bot' | 'skin'>> = {}) {
  const store = createStore(openDatabase(':memory:'))
  const app = createApp({ store, config, minecraft: async (name) => name, ...options })

  async function call(method: string, path: string, body?: unknown, as: { key?: string; user?: string } = {}) {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' }
    if (as.key) headers.Authorization = `Bearer ${as.key}`
    if (as.user) headers.Cookie = `eevent_session=${as.user}`
    const res = await app.request(`/api${path}`, { method, headers, ...(body !== undefined && { body: JSON.stringify(body) }) })
    return { status: res.status, body: (await res.json()) as any }
  }
  const login = (id: string, name: string, guilds: string[] = []) => {
    store.saveUser({ id, name, username: name.toLowerCase(), avatar: null }, guilds)
    return store.startSession(id)
  }
  return { store, app, call, login }
}
