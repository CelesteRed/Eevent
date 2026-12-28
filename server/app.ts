import { Hono, type Context } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { HTTPException } from 'hono/http-exception'
import type { EventSummary, Session } from '../shared/types.ts'
import { authRoutes, currentUser } from './auth.ts'
import type { Bot } from './bot.ts'
import type { Config } from './config.ts'
import { createHeads } from './heads.ts'
import { lookupMinecraft } from './minecraft.ts'
import { object, parsePreferences, parseReply, parseSetup, parseStart, UserError } from './parse.ts'
import { guestView, type Store, type StoredEvent } from './store.ts'

export interface AppOptions {
  store: Store
  config: Config
  /** Looked up per request: the bot connects after the site is already up. */
  bot?: () => Pick<Bot, 'access' | 'guildName' | 'announceOpen' | 'announceFinal' | 'inviteUrl'> | null
  minecraft?: (name: string) => Promise<string>
  skin?: ReturnType<typeof createHeads>
}

const bearer = (c: Context) => c.req.header('Authorization')?.replace(/^Bearer /, '') ?? ''
const readBody = async (c: Context) => object(await c.req.json().catch(() => null))

export function createApp({ store, config, bot = () => null, minecraft = lookupMinecraft, skin = createHeads() }: AppOptions) {
  const app = new Hono()

  const requireUser = (c: Context): string => {
    const id = currentUser(c, store)
    if (!id) throw new UserError(401, 'Log in first.')
    return id
  }

  /** The organizer link, the person who made the event, or anyone who manages its Discord server. */
  const requireOrganizer = async (c: Context): Promise<StoredEvent> => {
    const event = store.event(c.req.param('id') ?? '')
    if (store.keyMatches(event, bearer(c))) return event
    const userId = currentUser(c, store)
    if (userId) {
      if (event.ownerId === userId) return event
      if (event.guildId && (await bot()?.access(event.guildId, userId)) === 'manage') return event
    }
    throw new UserError(403, bearer(c) || userId ? 'You can’t manage this event.' : 'Log in, or use the organizer link.')
  }

  app.use('/api/*', bodyLimit({ maxSize: 64 * 1024 }))
  app.use('/api/*', async (c, next) => {
    await next()
    if (!c.res.headers.has('Cache-Control')) c.header('Cache-Control', 'no-store')
  })

  app.route('/api/auth', authRoutes(store, config))

  // The person

  app.get('/api/me', async (c) => {
    const id = currentUser(c, store)
    const user = id ? store.profile(id) : null
    const servers: Session['servers'] = []
    if (id && user) {
      const here = store.guildIds(id).flatMap((guild) => {
        const name = bot()?.guildName(guild)
        return name ? [{ id: guild, name }] : []
      })
      const access = await Promise.all(here.map((guild) => bot()?.access(guild.id, id)))
      servers.push(...here.filter((_, i) => access[i] === 'manage'))
    }
    return c.json({
      user, servers, loginEnabled: Boolean(config.clientId && config.clientSecret), inviteUrl: bot()?.inviteUrl ?? null,
    } satisfies Session)
  })

  app.patch('/api/me', async (c) => {
    const id = requireUser(c)
    const changes = parsePreferences(await readBody(c))
    if (changes.minecraft && changes.minecraft !== store.profile(id)?.minecraft) changes.minecraft = await minecraft(changes.minecraft)
    store.savePreferences(id, changes)
    return c.json(store.profile(id))
  })

  app.delete('/api/me', (c) => {
    store.deleteUser(requireUser(c))
    return c.json({ ok: true })
  })

  app.get('/api/me/events', async (c) => {
    const id = requireUser(c)
    const replied = store.repliedEvents(id)
    const repliedIds = new Set(replied.map((event) => event.id))
    const found = new Map<string, EventSummary>()
    const add = (event: StoredEvent, organizer: boolean) => {
      if (found.has(event.id)) return
      const { title, status, finalStart, serverName } = event
      found.set(event.id, { id: event.id, title, status, finalStart, serverName, organizer, replied: repliedIds.has(event.id) })
    }
    for (const event of store.ownedEvents(id)) add(event, true)
    const guilds = store.guildIds(id).filter((guild) => bot()?.guildName(guild))
    const access = await Promise.all(guilds.map((guild) => bot()?.access(guild, id)))
    guilds.forEach((guild, i) => {
      if (!access[i]) return
      for (const event of store.guildEvents(guild)) {
        if (access[i] === 'manage' || event.status === 'open') add(event, access[i] === 'manage')
      }
    })
    for (const event of replied) add(event, false)
    return c.json([...found.values()])
  })

  // Events

  app.post('/api/events', async (c) => {
    const body = await readBody(c)
    const setup = parseSetup(body)
    const ownerId = currentUser(c, store)
    let guild: { guildId?: string; guildName?: string } = {}
    if (body.serverId) {
      const guildId = String(body.serverId)
      if (!ownerId || (await bot()?.access(guildId, ownerId)) !== 'manage') throw new UserError(403, 'You can’t create events for that server.')
      guild = { guildId, guildName: bot()?.guildName(guildId) }
    }
    return c.json(store.createEvent(setup, { ownerId, ...guild }), 201)
  })

  app.get('/api/events/:id', (c) => c.json(guestView(store.event(c.req.param('id')))))

  app.get('/api/events/:id/replies/mine', (c) =>
    c.json({ reply: store.findReply(store.event(c.req.param('id')).id, { userId: currentUser(c, store), token: bearer(c) }) }),
  )

  app.put('/api/events/:id/replies/mine', async (c) => {
    const event = store.event(c.req.param('id'))
    const input = parseReply(await readBody(c), event)
    const userId = currentUser(c, store)
    const asker = { userId, token: bearer(c) }
    const known = (userId && store.profile(userId)?.minecraft) || store.findReply(event.id, asker)?.minecraft
    if (input.minecraft && input.minecraft !== known) input.minecraft = await minecraft(input.minecraft)
    const saved = store.saveReply(event, input, asker)
    if (userId && event.askMinecraft) store.savePreferences(userId, { minecraft: input.minecraft })
    return c.json({ ...saved, reply: store.findReply(event.id, { userId, token: saved.token ?? asker.token }) })
  })

  app.get('/api/heads/:reply', async (c) => {
    const name = store.minecraftName(c.req.param('reply'))
    const image = name && (await skin(name))
    if (!image) throw new UserError(404, 'No Minecraft skin.')
    return c.body(image, 200, { 'Content-Type': 'image/png', 'Cache-Control': 'private, max-age=3600' })
  })

  // Organizer

  app.get('/api/events/:id/organizer', async (c) => c.json(store.organizerView(await requireOrganizer(c))))

  app.put('/api/events/:id/organizer', async (c) => {
    const before = await requireOrganizer(c)
    const event = store.updateEvent(before, parseSetup(await readBody(c)))
    const announced = before.status === 'draft' ? await bot()?.announceOpen(event) : null
    return c.json({ event: store.organizerView(event), announced: announced ?? null })
  })

  app.put('/api/events/:id/organizer/final', async (c) => {
    const event = await requireOrganizer(c)
    if (event.status === 'draft') throw new UserError(409, 'Finish setting up the event first.')
    const { start } = await readBody(c)
    const next = store.setFinal(event, start === null ? null : parseStart(start))
    const announced = start !== null && start !== event.finalStart ? await bot()?.announceFinal(next) : null
    return c.json({ event: store.organizerView(next), announced: announced ?? null })
  })

  app.delete('/api/events/:id/organizer/replies/:reply', async (c) => {
    const event = await requireOrganizer(c)
    store.removeReply(event.id, c.req.param('reply'))
    return c.json(store.organizerView(event))
  })

  app.delete('/api/events/:id/organizer', async (c) => {
    store.deleteEvent((await requireOrganizer(c)).id)
    return c.json({ ok: true })
  })

  app.all('/api/*', () => {
    throw new UserError(404, 'Not found.')
  })

  app.onError((error, c) => {
    if (error instanceof UserError) return c.json({ error: error.message }, error.status)
    if (error instanceof HTTPException) return c.json({ error: error.message || 'Request failed.' }, error.status)
    console.error(error)
    return c.json({ error: 'The server hit an error. Try again.' }, 500)
  })

  return app
}
