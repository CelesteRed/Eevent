import assert from 'node:assert/strict'
import { test } from 'node:test'
import { addDays, today } from '../shared/days.ts'
import { toInstant } from '../shared/zones.ts'
import { evening, harness, mon, NY, sat, setup, sun } from './helpers.ts'

const create = async (h: ReturnType<typeof harness>) =>
  (await h.call('POST', '/events', setup)).body as { id: string; key: string }
const reply = (name: string, times = [evening(sat)], timeZone = NY) => ({ name, timeZone, times, minecraft: null })

test('create, reply, compare, choose, reopen', async () => {
  const h = harness()
  const { id, key } = await create(h)
  const view = (await h.call('GET', `/events/${id}`)).body
  assert.equal(view.title, 'Launch call')
  assert.deepEqual(view.hours, { from: 540, to: 1380 })
  for (const secret of ['replies', 'keyHash', 'ownerId', 'guildId', 'channelId']) assert.equal(secret in view, false, secret)

  assert.ok((await h.call('PUT', `/events/${id}/replies/mine`, reply('Ana'))).body.token)
  await h.call('PUT', `/events/${id}/replies/mine`, reply('Kei', [{ day: sun, from: 420, to: 720 }], 'Asia/Tokyo'))
  const organizer = (await h.call('GET', `/events/${id}/organizer`, undefined, { key })).body
  assert.deepEqual(organizer.replies.map((r: any) => [r.name, r.timeZone]), [['Ana', NY], ['Kei', 'Asia/Tokyo']])

  const start = toInstant(sat, 1140, NY)
  assert.equal((await h.call('PUT', `/events/${id}/organizer/final`, { start: start + 1 }, { key })).status, 400)
  assert.equal((await h.call('PUT', `/events/${id}/organizer/final`, { start }, { key })).body.event.finalStart, start)
  assert.equal((await h.call('PUT', `/events/${id}/replies/mine`, reply('Late'))).status, 409)
  assert.equal((await h.call('PUT', `/events/${id}/organizer`, setup, { key })).status, 409)
  await h.call('PUT', `/events/${id}/organizer/final`, { start: null }, { key })
  assert.equal((await h.call('PUT', `/events/${id}/replies/mine`, reply('Late'))).status, 200)
})

test('only the key, the owner or a server manager can organize', async () => {
  const access = { boss: 'manage', member: 'member' } as Record<string, 'manage' | 'member'>
  const h = harness({
    bot: () => ({
      access: async (guild, user) => (guild === 'g1' ? (access[user] ?? null) : null),
      guildName: (guild) => (guild === 'g1' ? 'Block Party' : undefined),
      announceOpen: async () => 'sent', announceFinal: async () => 'sent', inviteUrl: '',
    }),
  })
  const [owner, boss, member, stranger] = ['owner', 'boss', 'member', 'stranger'].map((id) => h.login(id, id, ['g1', 'g2'])) as [string, string, string, string]
  const { id, key } = h.store.createEvent(setup, { ownerId: 'owner', guildId: 'g1', guildName: 'Block Party' })
  const other = await create(h)
  const can = async (as: { key?: string; user?: string }) => (await h.call('GET', `/events/${id}/organizer`, undefined, as)).status
  assert.equal(await can({ key }), 200)
  assert.equal(await can({ user: owner }), 200)
  assert.equal(await can({ user: boss }), 200)
  for (const as of [{}, { key: other.key }, { user: member }, { user: stranger }, { user: 'forged' }]) {
    assert.equal(await can(as), 403, JSON.stringify(as))
    assert.equal((await h.call('PUT', `/events/${id}/organizer`, setup, as)).status, 403)
    assert.equal((await h.call('PUT', `/events/${id}/organizer/final`, { start: null }, as)).status, 403)
    assert.equal((await h.call('DELETE', `/events/${id}/organizer`, undefined, as)).status, 403)
  }

  assert.equal((await h.call('POST', '/events', { ...setup, serverId: 'g1' }, { user: member })).status, 403)
  assert.equal((await h.call('POST', '/events', { ...setup, serverId: 'g1' })).status, 403)
  assert.equal((await h.call('POST', '/events', { ...setup, serverId: 'g1' }, { user: boss })).status, 201)
  assert.deepEqual((await h.call('GET', '/me', undefined, { user: boss })).body.servers, [{ id: 'g1', name: 'Block Party' }])
  assert.deepEqual((await h.call('GET', '/me', undefined, { user: member })).body.servers, [])

  const list = async (user: string) => (await h.call('GET', '/me/events', undefined, { user })).body.map((e: any) => [e.id === id, e.organizer])
  assert.deepEqual(await list(owner), [[true, true]])
  assert.equal((await list(boss)).every(([, organizer]: any) => organizer), true)
  assert.equal((await list(member)).some(([, organizer]: any) => organizer), false)
  assert.deepEqual(await list(stranger), [])
})

test('drafts stay closed and unlisted until the organizer finishes them, and are announced once', async () => {
  let posts = 0
  const h = harness({
    bot: () => ({
      access: async () => 'member', guildName: () => 'S', announceOpen: async () => (posts++, 'sent'), announceFinal: async () => 'sent', inviteUrl: '',
    }),
  })
  const { id, key } = h.store.createEvent(setup, { guildId: 'g1' }, 'draft')
  const member = h.login('m', 'Mo', ['g1'])
  assert.equal((await h.call('PUT', `/events/${id}/replies/mine`, reply('Ana'))).status, 409)
  assert.deepEqual((await h.call('GET', '/me/events', undefined, { user: member })).body, [])
  assert.equal((await h.call('PUT', `/events/${id}/organizer`, setup, { key })).body.announced, 'sent')
  assert.equal((await h.call('PUT', `/events/${id}/organizer`, { ...setup, title: 'Renamed' }, { key })).body.announced, null)
  assert.equal(posts, 1)
  assert.equal((await h.call('GET', '/me/events', undefined, { user: member })).body[0].title, 'Renamed')
})

test('guests edit their own reply, and an account adopts one sent before logging in', async () => {
  const h = harness()
  const { id, key } = await create(h)
  const path = `/events/${id}/replies/mine`
  const { token } = (await h.call('PUT', path, reply('Ana'))).body
  await h.call('PUT', path, reply('Bo'))
  assert.equal((await h.call('PUT', path, reply(' ANA '))).status, 409)
  assert.equal((await h.call('PUT', path, reply('bo'), { key: token })).status, 409)

  const user = h.login('u1', 'Ana')
  await h.call('PUT', path, { ...reply('Ana', [evening(mon)]), minecraft: 'AnaBuilds' }, { key: token, user })
  const mine = (await h.call('GET', path, undefined, { user })).body.reply
  assert.deepEqual([mine.times[0].day, mine.minecraft, mine.discord], [mon, 'AnaBuilds', 'ana'])
  assert.equal((await h.call('GET', path, undefined, { key: token })).body.reply, null)

  await h.call('PATCH', '/me', { minecraft: 'AnaRenamed' }, { user })
  const { replies } = (await h.call('GET', `/events/${id}/organizer`, undefined, { key })).body
  assert.deepEqual(replies.map((r: any) => [r.name, r.minecraft]), [['Ana', 'AnaRenamed'], ['Bo', null]])

  const left = await h.call('DELETE', `/events/${id}/organizer/replies/${replies[1].id}`, undefined, { key })
  assert.equal(left.body.replies.length, 1)
  await h.call('DELETE', '/me', undefined, { user })
  assert.equal((await h.call('GET', `/events/${id}/organizer`, undefined, { key })).body.replies.length, 0)
  assert.equal((await h.call('GET', '/me', undefined, { user })).body.user, null)
})

test('Minecraft names only reach organizers who ask for them', async () => {
  const h = harness()
  const { id } = h.store.createEvent({ ...setup, askMinecraft: false })
  await h.call('PUT', `/events/${id}/replies/mine`, { ...reply('Ana'), minecraft: 'AnaBuilds' })
  const user = h.login('u1', 'Bo')
  await h.call('PATCH', '/me', { minecraft: 'BoMines' }, { user })
  await h.call('PUT', `/events/${id}/replies/mine`, reply('Bo'), { user })
  assert.deepEqual(h.store.organizerView(h.store.event(id)).replies.map((r) => r.minecraft), [null, null])
})

test('preferences are saved and checked', async () => {
  const h = harness()
  const user = h.login('u1', 'Ana')
  const usual = { weekdays: [1, 0, 1], from: 1080, to: 1500 }
  const saved = (await h.call('PATCH', '/me', { theme: 'dark', accent: 'blue', timeZone: 'Asia/Tokyo', usual }, { user })).body
  assert.deepEqual([saved.theme, saved.accent, saved.timeZone, saved.usual], ['dark', 'blue', 'Asia/Tokyo', { ...usual, weekdays: [0, 1] }])
  for (const body of [{ theme: 'neon' }, { accent: '#fff' }, { accent: 'pink' }, { accent: '#12345g' }, { accent: 'red;}' }, { timeZone: 'Mars' }, { minecraft: 'a b' }, { usual: { weekdays: [9], from: 0, to: 60 } }, { usual: { weekdays: [1], from: 60, to: 60 } }]) {
    assert.equal((await h.call('PATCH', '/me', body, { user })).status, 400, JSON.stringify(body))
  }
  assert.equal((await h.call('PATCH', '/me', { accent: '#D97FFF' }, { user })).body.accent, '#d97fff')
  assert.equal((await h.call('PATCH', '/me', { theme: 'dark' })).status, 401)
  await h.call('POST', '/auth/logout', {}, { user })
  assert.equal((await h.call('GET', '/me', undefined, { user })).body.user, null)
})

test('login goes to Discord and rejects a callback it did not start', async () => {
  const { app } = harness()
  const out = await app.request('/api/auth/login')
  const url = new URL(out.headers.get('Location')!)
  assert.equal(url.origin + url.pathname, 'https://discord.com/oauth2/authorize')
  assert.equal(url.searchParams.get('redirect_uri'), 'https://eevent.test/api/auth/callback')
  assert.equal(url.searchParams.get('scope'), 'identify guilds')
  assert.equal(url.href.includes('secret'), false)
  assert.match(out.headers.get('Set-Cookie')!, /HttpOnly; Secure; SameSite=Lax/)
  const forged = await app.request('/api/auth/callback?code=x&state=y', { headers: { Cookie: 'eevent_login=z' } })
  assert.equal(forged.headers.get('Location'), '/logged-in?error=expired')
})

test('rejects bad input', async () => {
  const h = harness()
  const bad = [
    { title: ' ' }, { title: 'x'.repeat(101) }, { days: [] }, { days: ['2027-02-30'] }, { days: [addDays(today(), -5)] },
    { duration: 45 }, { timeZone: 'Mars' }, { hours: { from: 600, to: 600 } }, { hours: { from: 600, to: 630 } }, { hours: null },
  ]
  for (const change of bad) assert.equal((await h.call('POST', '/events', { ...setup, ...change })).status, 400, JSON.stringify(change))
  const { id } = await create(h)
  const times = [[{ day: addDays(sat, -3), from: 0, to: 60 }], [{ day: sat, from: 60, to: 60 }], [{ day: sat, from: 0, to: 1441 }], [evening(sat), evening(sat)], 'x']
  for (const t of times) assert.equal((await h.call('PUT', `/events/${id}/replies/mine`, reply('Ana', t as any))).status, 400, JSON.stringify(t))
  assert.equal((await h.call('PUT', `/events/${id}/replies/mine`, reply('Ana', undefined, 'Mars'))).status, 400)
  assert.equal((await h.call('GET', '/events/missing')).status, 404)
})

test('the organizer can settle on a time nobody was asked about', async () => {
  const h = harness()
  const { id, key } = await create(h)
  const choose = async (start: unknown) => (await h.call('PUT', `/events/${id}/organizer/final`, { start }, { key }))
  const start = toInstant(addDays(sat, 20), 1155, NY)
  assert.equal((await choose(start)).body.event.finalStart, start)
  assert.equal((await h.call('GET', `/events/${id}`)).body.finalStart, start)
  const minute = Math.floor(Date.now() / 60_000) * 60_000
  for (const bad of [minute, minute - 86_400_000, start + 1, minute + 800 * 86_400_000, 'soon', undefined]) {
    assert.equal((await choose(bad)).status, 400, String(bad))
  }
})

test('organizers see Discord pictures, and heads only for events that ask for Minecraft names', async () => {
  const asked: string[] = []
  const h = harness({ skin: async (name) => (asked.push(name), name === 'AnaBuilds' ? new Uint8Array([1, 2, 3]) : null) })
  const { id } = await create(h)
  const other = h.store.createEvent({ ...setup, askMinecraft: false }).id
  h.store.saveUser({ id: '175928847299117063', name: 'Ana', username: 'ana', avatar: 'a_f00' })
  const user = h.store.startSession('175928847299117063')
  await h.call('PATCH', '/me', { minecraft: 'AnaBuilds' }, { user })
  for (const event of [id, other]) await h.call('PUT', `/events/${event}/replies/mine`, { ...reply('Ana'), minecraft: 'AnaBuilds' }, { user })
  await h.call('PUT', `/events/${id}/replies/mine`, reply('Bo'))
  const [ana, bo] = h.store.replies(id)
  assert.equal(ana!.avatar, 'https://cdn.discordapp.com/avatars/175928847299117063/a_f00.png?size=128')
  assert.equal(bo!.avatar, null)
  h.store.saveUser({ id: '175928847299117063', name: 'Ana', username: 'ana', avatar: null })
  assert.match(h.store.replies(id)[0]!.avatar!, /embed\/avatars\/[0-5]\.png$/)

  const head = await h.app.request(`/api/heads/${ana!.id}`)
  assert.deepEqual([head.status, head.headers.get('Content-Type'), head.headers.get('Cache-Control')], [200, 'image/png', 'private, max-age=3600'])
  for (const missing of [bo!.id, h.store.replies(other)[0]!.id, 'nope']) assert.equal((await h.app.request(`/api/heads/${missing}`)).status, 404)
  assert.deepEqual(asked, ['AnaBuilds'])
})
