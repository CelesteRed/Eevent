import assert from 'node:assert/strict'
import { test } from 'node:test'
import { MessageFlags, PermissionFlagsBits, PermissionsBitField } from 'discord.js'
import { commands } from '../server/bot-commands.ts'
import { createHandlers } from '../server/bot-handlers.ts'
import { toInstant } from '../shared/zones.ts'
import { evening, harness, mon, NY, sat, setup, sun } from './helpers.ts'

type Sent = { kind: string; content?: string; flags?: number; components: any[]; json: any[] }

/** Stands in for Discord: runs a handler and records what it answered, like the client would show it. */
function discord(publicUrl = 'https://eevent.test') {
  const { store } = harness()
  const handlers = createHandlers({ store, config: { publicUrl }, minecraft: async (name) => name })

  const draw = (kind: string, body: any): Sent => {
    const json = (body.components ?? []).map((row: any) => row.toJSON())
    return {
      kind, json, content: body.content, flags: body.flags,
      components: json.map((row: any) => ({ components: row.components.map((c: any) => ({ ...c, customId: c.custom_id })) })),
    }
  }

  async function send(kind: string, fields: object, { user = 'u1', guild = 'g1', permissions = [] as bigint[], message = undefined as Sent | undefined } = {}) {
    const out: Sent[] = []
    const is = (name: string) => () => name === kind
    const interaction: any = {
      isAutocomplete: is('autocomplete'), isChatInputCommand: is('command'), isButton: is('button'), isStringSelectMenu: is('select'), isModalSubmit: is('modal'),
      isFromMessage: () => Boolean(message),
      message: message && { components: message.components, flags: { has: () => message.flags === MessageFlags.Ephemeral } },
      user: { id: user, username: user, globalName: user.toUpperCase(), avatar: null }, member: { displayName: user.toUpperCase() },
      guildId: guild, guild: { name: 'Block Party' }, channelId: 'c1',
      memberPermissions: new PermissionsBitField(permissions), appPermissions: new PermissionsBitField([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages]),
      deferred: false, replied: false,
      async reply(body: any) { this.replied = true; out.push(draw('reply', body)) },
      async update(body: any) { this.replied = true; out.push({ ...draw('update', body), flags: MessageFlags.Ephemeral }) },
      async deferReply() { this.deferred = true },
      async editReply(body: any) { out.push(draw('edit', body)) },
      async followUp(body: any) { out.push(draw('followUp', body)) },
      async showModal(modal: any) { this.replied = true; out.push({ kind: 'modal', components: [], json: [modal.toJSON()] }) },
      async respond(choices: any) { out.push({ kind: 'choices', components: [], json: choices }) },
      ...fields,
    }
    await handlers.handle(interaction)
    assert.equal(out.length, 1, 'every interaction gets exactly one answer')
    return out[0]!
  }

  const options = (sub: string, values: Record<string, string>, focused?: string) => ({
    options: {
      getSubcommand: () => sub, getString: (name: string) => values[name] ?? null,
      getFocused: () => ({ name: focused, value: values[focused ?? ''] ?? '' }),
    },
  })
  return {
    store, handlers,
    command: (sub: string, values: Record<string, string> = {}, who = {}) => send('command', options(sub, values), who),
    complete: (sub: string, focused: string, value: string, who = {}) => send('autocomplete', options(sub, { [focused]: value }, focused), who),
    click: (customId: string, message?: Sent, who = {}) => send('button', { customId }, { ...who, message }),
    select: (customId: string, values: string[], message: Sent, who = {}) => send('select', { customId, values }, { ...who, message }),
    modal: (customId: string, zone: string, message?: Sent, who = {}) => send('modal', { customId, fields: { getTextInputValue: () => zone } }, { ...who, message }),
  }
}

const picked = (sent: Sent, field: string) =>
  sent.components.flatMap((r) => r.components).find((c) => c.customId?.split(':')[1] === field)?.options.filter((o: any) => o.default).map((o: any) => o.value)
const button = (sent: Sent, action: string) => sent.json.flatMap((r) => r.components).find((c: any) => c.custom_id?.split(':')[1] === action)

test('has the commands that were asked for, in servers only', () => {
  const [event] = commands
  assert.deepEqual(event!.options!.map((o) => o.name), ['list', 'info', 'join', 'setup', 'create'])
  assert.deepEqual(event!.contexts, [0])
})

test('join: asks for a time zone, then weekdays and hours, and saves', async () => {
  const d = discord()
  const { id } = d.store.createEvent(setup, { guildId: 'g1' })

  const modal = await d.command('join', { event: id })
  assert.equal(modal.kind, 'modal')
  let panel = await d.modal(modal.json[0].custom_id, 'los angeles')
  assert.equal(panel.flags, MessageFlags.Ephemeral)
  assert.match(panel.content!, /Los Angeles \(UTC-/)
  assert.equal(button(panel, 'save').disabled, true)

  panel = await d.select(`join:days:${id}`, ['0', '6'], panel)
  panel = await d.select(`join:from:${id}`, ['1200'], panel)
  assert.deepEqual([picked(panel, 'days'), picked(panel, 'from')], [['0', '6'], ['1200']])
  panel = await d.select(`join:to:${id}`, ['1560'], panel)
  assert.equal(button(panel, 'save').disabled, false)

  const done = await d.click(`join:save:${id}`, panel)
  assert.match(done.content!, /free on 2 days, 8:00 PM to 2:00 AM the next day Los Angeles time/)
  assert.match(done.content!, /needs your Minecraft username/)
  const [saved] = d.store.replies(id)
  assert.deepEqual(saved!.times, [{ day: sat, from: 1200, to: 1560 }, { day: sun, from: 1200, to: 1560 }])
  assert.deepEqual([saved!.timeZone, saved!.discord], ['America/Los_Angeles', 'u1'])

  // Coming back starts from the saved answer; a new event starts from the usual one.
  assert.deepEqual(picked(await d.command('join', { event: id }), 'days'), ['0', '6'])
  const other = d.store.createEvent({ ...setup, days: [sun, mon] }, { guildId: 'g1' })
  const next = await d.command('join', { event: other.id })
  assert.deepEqual([picked(next, 'days'), picked(next, 'from')], [['0'], ['1200']])
})

test('join: moving the start keeps the end after it; changing zone keeps the choices', async () => {
  const d = discord()
  const { id } = d.store.createEvent(setup, { guildId: 'g1' })
  let panel = await d.command('join', { event: id, timezone: 'NYC'.replace('NYC', 'new york') })
  panel = await d.select(`join:from:${id}`, ['1080'], panel)
  panel = await d.select(`join:to:${id}`, ['1320'], panel)
  panel = await d.select(`join:from:${id}`, ['1380'], panel)
  assert.deepEqual(picked(panel, 'to'), [String(1320 + 1440)])
  panel = await d.select(`join:days:${id}`, ['6'], panel)
  const moved = await d.modal(`zone:${id}`, 'london', panel)
  assert.equal(moved.kind, 'update')
  assert.deepEqual([picked(moved, 'from'), picked(moved, 'days')], [['1380'], ['6']])
  assert.match((await d.modal(`zone:${id}`, 'qqqq', panel)).content!, /don’t know the time zone/)
})

test('join: "none of these work" is an answer', async () => {
  const d = discord()
  const { id } = d.store.createEvent(setup, { guildId: 'g1' })
  const panel = await d.command('join', { event: id, timezone: 'Berlin' })
  await d.click(`join:none:${id}`, panel)
  assert.deepEqual(d.store.replies(id)[0]!.times, [])
})

test('create: needs permission, hides the link, and starts as a draft', async () => {
  const d = discord()
  assert.match((await d.command('create', { name: 'UHC' })).content!, /needs the Manage Events/)
  assert.equal(d.store.guildEvents('g1').length, 0)
  for (const [i, permission] of [PermissionFlagsBits.ManageEvents, PermissionFlagsBits.ManageGuild, PermissionFlagsBits.Administrator].entries()) {
    const made = await d.command('create', { name: 'UHC' }, { permissions: [permission] })
    assert.equal(made.flags, MessageFlags.Ephemeral)
    const url = new URL(made.json[0].components[0].url)
    const event = d.store.guildEvents('g1')[0]!
    assert.equal(d.store.guildEvents('g1').length, i + 1)
    assert.deepEqual([event.status, event.ownerId, event.channelId, event.serverName], ['draft', 'u1', 'c1', 'Block Party'])
    assert.equal(url.pathname, `/e/${event.id}/organizer`)
    assert.equal(d.store.keyMatches(event, url.hash.slice(1)), true)
  }
  assert.match((await d.command('list')).content!, /No upcoming events/)
  assert.match((await d.command('list', {}, { permissions: [PermissionFlagsBits.ManageGuild] })).content!, /Being set up/)
})

test('events never leak between servers', async () => {
  const d = discord()
  const { id } = d.store.createEvent(setup, { guildId: 'g1' })
  const elsewhere = { guild: 'g2' }
  assert.match((await d.command('info', { event: id }, elsewhere)).content!, /no event like that/)
  assert.match((await d.command('join', { event: id, timezone: 'Berlin' }, elsewhere)).content!, /no event like that/)
  assert.deepEqual((await d.complete('info', 'event', '', elsewhere)).json, [])
  assert.deepEqual((await d.complete('info', 'event', 'laun')).json, [{ name: 'Launch call', value: id }])
})

test('info, list and posts: escaped, counted, and closed once a time is chosen', async () => {
  const d = discord()
  const { id } = d.store.createEvent({ ...setup, title: '@everyone **hi**', details: '*'.repeat(1000) }, { guildId: 'g1', channelId: 'c1' })
  const info = await d.command('info', { event: id })
  assert.ok(info.content!.length <= 2000)
  assert.match(info.content!, /@everyone \\\*\\\*hi/)
  assert.ok(button(info, 'join'))
  const post = d.handlers.openMessage(d.store.event(id))
  assert.ok(post.content.length <= 2000)
  assert.deepEqual(post.allowedMentions, { parse: [] })

  d.store.saveReply(d.store.event(id), { name: 'Ana', timeZone: NY, times: [evening(sat)], minecraft: null }, {})
  const start = toInstant(sat, 1140, NY)
  const final = d.handlers.finalMessage(d.store.setFinal(d.store.event(id), start))
  assert.ok(final.content.includes(`<t:${start / 1000}:F>`) && final.content.includes('1 person can make it'))
  assert.match((await d.command('list')).content!, /<t:\d+:F>/)
  assert.match((await d.click(`open:join:${id}`)).content!, /already set for/)
  assert.deepEqual((await d.complete('join', 'event', '')).json, [])
})

test('setup: saves time zone, Minecraft name and usual hours', async () => {
  const d = discord()
  let panel = await d.command('setup', { timezone: 'JST', minecraft: 'AnaBuilds' })
  assert.match(panel.content!, /Tokyo \(UTC\+9\)[\s\S]*AnaBuilds/)
  panel.flags = MessageFlags.Ephemeral
  panel = await d.select('usual:days:-', ['0', '1'], panel)
  panel = await d.select('usual:from:-', ['1080'], panel)
  panel = await d.select('usual:to:-', ['1320'], panel)
  assert.match((await d.click('usual:save:-', panel)).content!, /Sunday, Monday, 6:00 PM to 10:00 PM/)
  const profile = d.store.profile('u1')!
  assert.deepEqual([profile.timeZone, profile.minecraft, profile.usual], ['Asia/Tokyo', 'AnaBuilds', { weekdays: [0, 1], from: 1080, to: 1320 }])
  assert.match((await d.command('setup', { minecraft: 'bad name' })).content!, /3 to 16 letters/)
})

test('localhost links go in the text, because Discord rejects them as buttons', async () => {
  const d = discord('http://localhost:5173')
  const { id } = d.store.createEvent(setup, { guildId: 'g1' })
  const info = await d.command('info', { event: id })
  assert.ok(info.content!.includes(`http://localhost:5173/e/${id}`))
  assert.equal(info.json[0].components.length, 1)
})
