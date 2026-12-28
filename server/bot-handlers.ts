import {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, escapeMarkdown, LabelBuilder, MessageFlags, ModalBuilder, PermissionFlagsBits,
  StringSelectMenuBuilder, StringSelectMenuOptionBuilder, TextInputBuilder, TextInputStyle,
  type AutocompleteInteraction, type ButtonInteraction, type ChatInputCommandInteraction, type GuildMember, type Interaction,
  type InteractionReplyOptions, type MessageActionRowComponentBuilder, type ModalSubmitInteraction, type PermissionsBitField,
  type StringSelectMenuInteraction,
} from 'discord.js'
import { today, weekday, type Day } from '../shared/days.ts'
import { guestDays, schedule } from '../shared/schedule.ts'
import type { Hours, Profile } from '../shared/types.ts'
import { offsetLabel, parseZone, searchZones, zoneName } from '../shared/zones.ts'
import { clock, count, shortDate, span, stamp, WEEKDAYS } from './bot-text.ts'
import type { Config } from './config.ts'
import { parseMinecraft, UserError } from './parse.ts'
import type { Store, StoredEvent } from './store.ts'

type Row = ActionRowBuilder<MessageActionRowComponentBuilder>
type Panel = { content: string; components: Row[] }
type Replyable = ChatInputCommandInteraction | ButtonInteraction | StringSelectMenuInteraction | ModalSubmitInteraction

interface Context {
  store: Store
  config: Pick<Config, 'publicUrl'>
  minecraft: (name: string) => Promise<string>
}

/** What a half-filled panel holds. It lives in the message itself, so nothing is lost if the bot restarts. */
export interface Draft {
  weekdays: number[]
  from: number | null
  to: number | null
}

const NONE = '-'
const row = (...items: MessageActionRowComponentBuilder[]): Row =>
  new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(...items)

const MANAGE = [PermissionFlagsBits.ManageGuild, PermissionFlagsBits.ManageEvents]
/** Administrators and the owner pass every permission check. */
export const canManage = (permissions: Readonly<PermissionsBitField> | null) => Boolean(permissions?.any(MANAGE))

export const person = (user: { id: string; username: string; globalName: string | null; avatar: string | null }) => ({
  id: user.id, name: user.globalName ?? user.username, username: user.username, avatar: user.avatar,
})

export function createHandlers({ store, config, minecraft }: Context) {
  const eventUrl = (id: string) => `${config.publicUrl}/e/${id}`
  const title = (event: StoredEvent) => `**${escapeMarkdown(event.title)}**`

  /** Escaping can double the length, and a message holds 2,000 characters. */
  const details = (event: StoredEvent) => {
    const text = escapeMarkdown(event.details)
    return text.length > 1200 ? `${text.slice(0, 1200)}…` : text
  }

  /** Discord refuses link buttons to localhost, so during development the address goes in the text. */
  const reachable = !/^https?:\/\/(localhost|127\.|\[::1\])/.test(config.publicUrl)
  const linkTo = (label: string, url: string) => ({
    buttons: reachable ? [new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel(label).setURL(url)] : [],
    text: reachable ? '' : `\n${label}: ${url}`,
  })

  /** Events are only visible from the server they belong to, even if someone types an id by hand. */
  const eventHere = (id: string, guildId: string | null): StoredEvent => {
    const event = store.event(id)
    if (!guildId || event.guildId !== guildId) throw new UserError(404, 'There’s no event like that in this server. See /event list.')
    return event
  }

  const isUpcoming = (event: StoredEvent) =>
    event.finalStart ? event.finalStart + event.duration * 60_000 > Date.now() : event.days.at(-1)! >= today()

  const requireOpen = (event: StoredEvent) => {
    if (event.status === 'draft') throw new UserError(409, `${title(event)} isn’t ready yet.`)
    if (event.finalStart) throw new UserError(409, `${title(event)} is already set for ${stamp(event.finalStart)}.`)
  }

  // Panels

  const hourOption = (minutes: number, selected: number | null) =>
    new StringSelectMenuOptionBuilder().setLabel(clock(minutes)).setValue(String(minutes)).setDefault(minutes === selected)

  function timeMenus(prefix: string, id: string, draft: Draft): Row[] {
    const starts = Array.from({ length: 24 }, (_, i) => i * 60)
    const base = draft.from ?? 0
    const ends = Array.from({ length: 24 }, (_, i) => base + (i + 1) * 60)
    // Half hours set on the site have to survive a trip through this panel.
    const include = (list: number[], value: number | null) =>
      value === null || list.includes(value) ? list : [...list, value].sort((a, b) => a - b)
    return [
      row(
        new StringSelectMenuBuilder().setCustomId(`${prefix}:from:${id}`).setPlaceholder('Free from')
          .addOptions(include(starts, draft.from).map((m) => hourOption(m, draft.from))),
      ),
      row(
        new StringSelectMenuBuilder().setCustomId(`${prefix}:to:${id}`).setPlaceholder('Until').setDisabled(draft.from === null)
          .addOptions(include(ends, draft.to).map((m) => hourOption(m, draft.to))),
      ),
    ]
  }

  function dayMenu(prefix: string, id: string, draft: Draft, dates: Day[] | null): Row {
    const options = WEEKDAYS.flatMap((label, index) => {
      const matching = dates?.filter((day) => weekday(day) === index)
      if (matching && !matching.length) return []
      const option = new StringSelectMenuOptionBuilder().setLabel(label).setValue(String(index)).setDefault(draft.weekdays.includes(index))
      if (matching) {
        const extra = matching.length - 4
        option.setDescription(matching.slice(0, 4).map(shortDate).join(', ') + (extra > 0 ? ` and ${extra} more` : ''))
      }
      return [option]
    })
    return row(
      new StringSelectMenuBuilder().setCustomId(`${prefix}:days:${id}`).setPlaceholder('Days you’re free')
        .setMinValues(0).setMaxValues(options.length).addOptions(options),
    )
  }

  const ready = (draft: Draft) => draft.weekdays.length > 0 && draft.from !== null && draft.to !== null

  function joinPanel(event: StoredEvent, zone: string, wanted: Draft): Panel {
    const dates = guestDays(event, zone).filter((day) => day >= today())
    // Someone's usual weekdays may not all be on offer.
    const draft = { ...wanted, weekdays: wanted.weekdays.filter((index) => dates.some((day) => weekday(day) === index)) }
    if (!dates.length) throw new UserError(409, `Every day offered for ${title(event)} has passed.`)
    const link = linkTo('Pick exact dates', eventUrl(event.id))
    return {
      content: `When are you free for ${title(event)}?\nTimes are in your time zone, ${zoneName(zone)} (${offsetLabel(zone)}).${link.text}`,
      components: [
        dayMenu('join', event.id, draft, dates),
        ...timeMenus('join', event.id, draft),
        row(
          new ButtonBuilder().setCustomId(`join:save:${event.id}`).setLabel('Save').setStyle(ButtonStyle.Primary).setDisabled(!ready(draft)),
          new ButtonBuilder().setCustomId(`join:none:${event.id}`).setLabel('None of these work').setStyle(ButtonStyle.Secondary),
          new ButtonBuilder().setCustomId(`join:zone:${event.id}`).setLabel('Change time zone').setStyle(ButtonStyle.Secondary),
          ...link.buttons,
        ),
      ],
    }
  }

  function usualPanel(profile: Profile, draft: Draft): Panel {
    return {
      content: [
        `Time zone: ${profile.timeZone ? `${zoneName(profile.timeZone)} (${offsetLabel(profile.timeZone)})` : 'not set'}`,
        `Minecraft: ${profile.minecraft ? escapeMarkdown(profile.minecraft) : 'not set. Add it with the minecraft option on /event setup.'}`,
        '',
        'When are you usually free? New events start from this, and you can still change each one.',
      ].join('\n'),
      components: [
        dayMenu('usual', NONE, draft, null),
        ...timeMenus('usual', NONE, draft),
        row(
          new ButtonBuilder().setCustomId(`usual:save:${NONE}`).setLabel('Save').setStyle(ButtonStyle.Primary).setDisabled(!ready(draft)),
          new ButtonBuilder().setCustomId(`usual:zone:${NONE}`).setLabel('Change time zone').setStyle(ButtonStyle.Secondary),
        ),
      ],
    }
  }

  /** Reads the panel back from the message it was drawn in. */
  function readDraft(interaction: StringSelectMenuInteraction | ButtonInteraction | ModalSubmitInteraction): Draft {
    const draft: Draft = { weekdays: [], from: null, to: null }
    for (const line of interaction.message?.components ?? []) {
      for (const item of 'components' in line ? line.components : []) {
        if (!('options' in item) || !item.customId) continue
        const chosen = item.options.filter((option) => option.default).map((option) => Number(option.value))
        const field = item.customId.split(':')[1]
        if (field === 'days') draft.weekdays = chosen
        if (field === 'from') draft.from = chosen[0] ?? null
        if (field === 'to') draft.to = chosen[0] ?? null
      }
    }
    return draft
  }

  function zoneModal(target: string) {
    return new ModalBuilder().setCustomId(`zone:${target}`).setTitle('Your time zone').addLabelComponents(
      new LabelBuilder().setLabel('City or time zone').setDescription('For example Chicago, London, PST or CET').setTextInputComponent(
        new TextInputBuilder().setCustomId('zone').setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(60),
      ),
    )
  }

  /** Starts from an earlier reply, or else from the person's usual free time. */
  function firstDraft(event: StoredEvent, profile: Profile): Draft {
    const own = store.findReply(event.id, { userId: profile.id })
    if (own?.times.length) {
      return { weekdays: [...new Set(own.times.map((t) => weekday(t.day)))], from: own.times[0]!.from, to: own.times[0]!.to }
    }
    return profile.usual ? { ...profile.usual } : { weekdays: [], from: null, to: null }
  }

  const whisper = (body: InteractionReplyOptions): InteractionReplyOptions => ({
    ...body, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] },
  })

  const profileOf = (interaction: Interaction): Profile => {
    store.saveUser(person(interaction.user))
    return store.profile(interaction.user.id)!
  }

  async function openJoin(interaction: ChatInputCommandInteraction | ButtonInteraction, event: StoredEvent, typedZone?: string | null) {
    requireOpen(event)
    const profile = profileOf(interaction)
    if (typedZone) {
      const zone = findZone(typedZone)
      store.savePreferences(profile.id, { timeZone: zone })
      profile.timeZone = zone
    }
    if (!profile.timeZone) return interaction.showModal(zoneModal(event.id))
    await interaction.reply(whisper(joinPanel(event, profile.timeZone, firstDraft(event, profile))))
  }

  function findZone(typed: string): string {
    const zone = parseZone(typed) ?? searchZones(typed, 1)[0]
    if (!zone) throw new UserError(400, `I don’t know the time zone “${escapeMarkdown(typed)}”. Try the nearest big city.`)
    return zone
  }

  // Commands

  function statusLine(event: StoredEvent): string {
    if (event.status === 'draft') return 'Being set up'
    if (event.finalStart) return stamp(event.finalStart)
    return `Collecting times, ${count(store.replies(event.id).length, 'reply', 'replies')} so far`
  }

  const subcommands: Record<string, (interaction: ChatInputCommandInteraction) => Promise<unknown>> = {
    async list(interaction) {
      const manager = canManage(interaction.memberPermissions)
      const events = store.guildEvents(interaction.guildId!).filter((event) => event.status === 'draft' ? manager : isUpcoming(event))
      if (!events.length) {
        return interaction.reply(whisper({
          content: `No upcoming events in this server.${manager ? ' Start one with /event create.' : ''}`,
        }))
      }
      const lines = events.slice(0, 12).map((event) => `${title(event)}\n${statusLine(event)}`)
      if (events.length > 12) lines.push(`And ${events.length - 12} more. Search for them in /event info.`)
      return interaction.reply(whisper({ content: lines.join('\n\n') }))
    },

    async info(interaction) {
      const event = eventHere(interaction.options.getString('event', true), interaction.guildId)
      if (event.status === 'draft') throw new UserError(409, `${title(event)} is still being set up.`)
      const upcoming = event.days.filter((day) => day >= today())
      const lines = [title(event)]
      if (event.details) lines.push(details(event))
      lines.push('', statusLine(event), `Lasts ${event.duration < 60 ? '30 minutes' : count(event.duration / 60, 'hour')}`)
      if (!event.finalStart && upcoming.length) {
        const range = upcoming.length === 1 ? shortDate(upcoming[0]!) : `${count(upcoming.length, 'day')} from ${shortDate(upcoming[0]!)} to ${shortDate(upcoming.at(-1)!)}`
        lines.push(`On offer: ${range}`)
      }
      const link = linkTo('Open on the site', eventUrl(event.id))
      const buttons = event.finalStart || !upcoming.length ? link.buttons : [joinButton(event), ...link.buttons]
      return interaction.reply(whisper({ content: lines.join('\n') + link.text, components: buttons.length ? [row(...buttons)] : [] }))
    },

    async join(interaction) {
      const event = eventHere(interaction.options.getString('event', true), interaction.guildId)
      return openJoin(interaction, event, interaction.options.getString('timezone'))
    },

    async setup(interaction) {
      let profile = profileOf(interaction)
      const typedZone = interaction.options.getString('timezone')
      const typedName = parseMinecraft(interaction.options.getString('minecraft'))
      const timeZone = typedZone ? findZone(typedZone) : profile.timeZone
      if (typedName) {
        // Checking the name can take longer than Discord waits for a first answer.
        await interaction.deferReply({ flags: MessageFlags.Ephemeral })
        store.savePreferences(profile.id, { minecraft: await minecraft(typedName) })
      }
      store.savePreferences(profile.id, { timeZone })
      profile = store.profile(profile.id)!
      const panel = usualPanel(profile, profile.usual ?? { weekdays: [], from: null, to: null })
      return interaction.deferred ? interaction.editReply(panel) : interaction.reply(whisper(panel))
    },

    async create(interaction) {
      if (!canManage(interaction.memberPermissions)) {
        throw new UserError(403, 'Creating events needs the Manage Events or Manage Server permission.')
      }
      const profile = profileOf(interaction)
      const now = new Date()
      const { id, key } = store.createEvent(
        {
          title: interaction.options.getString('name', true).trim() || 'Untitled event',
          details: interaction.options.getString('details')?.trim() ?? '',
          timeZone: profile.timeZone ?? 'UTC',
          days: [today(now)],
          hours: { from: 9 * 60, to: 23 * 60 },
          duration: 60,
          askMinecraft: false,
        },
        { ownerId: profile.id, guildId: interaction.guildId, guildName: interaction.guild?.name, channelId: interaction.channelId },
        'draft',
      )
      const link = linkTo('Finish setup', `${eventUrl(id)}/organizer#${key}`)
      const canPost = interaction.appPermissions.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages])
      return interaction.reply(whisper({
        content: [
          `Created ${title(store.event(id))}. Choose the days and hours on the site.`,
          canPost
            ? 'When you publish it, I’ll post it in this channel with a button to join.'
            : 'I can’t send messages in this channel, so I won’t be able to post it here. People can still find it with /event list.',
          'The link lets anyone manage this event, so don’t share it.',
        ].join('\n') + link.text,
        components: link.buttons.length ? [row(...link.buttons)] : [],
      }))
    },
  }

  const joinButton = (event: StoredEvent) =>
    new ButtonBuilder().setCustomId(`open:join:${event.id}`).setLabel('Say when I’m free').setStyle(ButtonStyle.Primary)

  // Panel actions

  function saveJoin(interaction: ButtonInteraction, event: StoredEvent, hours: Hours | null, weekdays: number[]): Panel {
    const profile = profileOf(interaction)
    if (!profile.timeZone) throw new UserError(400, 'Set your time zone first.')
    const dates = hours ? guestDays(event, profile.timeZone).filter((day) => day >= today() && weekdays.includes(weekday(day))) : []
    const member = interaction.member as GuildMember | null
    const name = member?.displayName ?? person(interaction.user).name
    const own = store.findReply(event.id, { userId: profile.id })
    store.saveReply(
      event,
      {
        name: own?.name ?? store.freeName(event.id, { ...person(interaction.user), name }),
        timeZone: profile.timeZone,
        times: dates.map((day) => ({ day, ...hours! })),
        minecraft: profile.minecraft,
      },
      { userId: profile.id },
    )
    // The first real answer doubles as the person's usual free time.
    if (hours && !profile.usual) store.savePreferences(profile.id, { usual: { weekdays, ...hours } })
    const lines = [
      hours
        ? `Saved for ${title(event)}. You’re free on ${count(dates.length, 'day')}, ${span(hours)} ${zoneName(profile.timeZone)} time.`
        : `Saved for ${title(event)}. None of the days work for you.`,
      'Run /event join again to change it.',
    ]
    if (event.askMinecraft && !profile.minecraft) lines.push('The organizer needs your Minecraft username. Add it with /event setup.')
    return { content: lines.join('\n'), components: [] }
  }

  async function onButton(interaction: ButtonInteraction) {
    const [scope, action, id] = interaction.customId.split(':') as [string, string, string]
    if (action === 'zone') return interaction.showModal(zoneModal(id))
    if (scope === 'usual' && action === 'save') {
      const draft = readDraft(interaction)
      if (!ready(draft)) throw new UserError(400, 'Choose days and hours first.')
      const usual = { weekdays: draft.weekdays, from: draft.from!, to: draft.to! }
      store.savePreferences(profileOf(interaction).id, { usual })
      const names = usual.weekdays.map((d) => WEEKDAYS[d]).join(', ')
      return interaction.update({ content: `Saved. You’re usually free ${names}, ${span(usual)}.`, components: [] })
    }
    const event = eventHere(id, interaction.guildId)
    if (scope === 'open') return openJoin(interaction, event)
    if (action === 'none') return interaction.update(saveJoin(interaction, event, null, []))
    if (action === 'save') {
      const { weekdays, from, to } = readDraft(interaction)
      if (!weekdays.length || from === null || to === null) throw new UserError(400, 'Choose days and hours first.')
      return interaction.update(saveJoin(interaction, event, { from, to }, weekdays))
    }
  }

  async function onSelect(interaction: StringSelectMenuInteraction) {
    const [scope, field, id] = interaction.customId.split(':') as [string, string, string]
    const draft = readDraft(interaction)
    const values = interaction.values.map(Number)
    if (field === 'days') draft.weekdays = values
    if (field === 'to') draft.to = values[0] ?? null
    if (field === 'from') {
      draft.from = values[0] ?? null
      // Keep the end if it still makes sense: 8 PM stays 8 PM when the start moves.
      if (draft.to !== null && draft.from !== null) {
        const end = draft.to % 1440
        draft.to = end > draft.from ? end : end + 1440
      }
    }
    const profile = profileOf(interaction)
    if (scope === 'usual') return interaction.update(usualPanel(profile, draft))
    const event = eventHere(id, interaction.guildId)
    requireOpen(event)
    if (!profile.timeZone) throw new UserError(400, 'Set your time zone first.')
    return interaction.update(joinPanel(event, profile.timeZone, draft))
  }

  async function onModal(interaction: ModalSubmitInteraction) {
    const id = interaction.customId.split(':')[1]!
    const profile = profileOf(interaction)
    const timeZone = findZone(interaction.fields.getTextInputValue('zone'))
    store.savePreferences(profile.id, { timeZone })
    profile.timeZone = timeZone
    const existing = readDraft(interaction)
    const onPanel = interaction.isFromMessage() && interaction.message.flags.has(MessageFlags.Ephemeral) &&
      interaction.message.components.length > 1
    let panel: Panel
    if (id === NONE) panel = usualPanel(profile, existing)
    else {
      const event = eventHere(id, interaction.guildId)
      requireOpen(event)
      panel = joinPanel(event, timeZone, onPanel ? existing : firstDraft(event, profile))
    }
    // From the panel itself, redraw it. From the public post, answer privately.
    if (onPanel) return interaction.update(panel)
    return interaction.reply(whisper(panel))
  }

  async function onAutocomplete(interaction: AutocompleteInteraction) {
    const { name, value } = interaction.options.getFocused(true)
    if (name === 'timezone') {
      return interaction.respond(searchZones(value).map((zone) => ({ name: `${zoneName(zone)} (${offsetLabel(zone)})`, value: zone })))
    }
    const joining = interaction.options.getSubcommand() === 'join'
    const typed = value.toLowerCase()
    const events = store.guildEvents(interaction.guildId ?? '').filter((event) =>
      event.status === 'open' && isUpcoming(event) && !(joining && event.finalStart) && event.title.toLowerCase().includes(typed))
    return interaction.respond(events.slice(0, 25).map((event) => ({ name: event.title.slice(0, 100), value: event.id })))
  }

  async function explain(interaction: Replyable, error: unknown) {
    if (!(error instanceof UserError)) console.error('Bot command failed:', error)
    const content = error instanceof UserError ? error.message : 'Something went wrong on our side. Try again.'
    if (interaction.deferred || interaction.replied) await interaction.followUp(whisper({ content }))
    else await interaction.reply(whisper({ content }))
  }

  return {
    async handle(interaction: Interaction): Promise<void> {
      try {
        if (interaction.isAutocomplete()) await onAutocomplete(interaction)
        else if (interaction.isChatInputCommand()) await subcommands[interaction.options.getSubcommand()]?.(interaction)
        else if (interaction.isButton()) await onButton(interaction)
        else if (interaction.isStringSelectMenu()) await onSelect(interaction)
        else if (interaction.isModalSubmit()) await onModal(interaction)
      } catch (error) {
        if (interaction.isAutocomplete()) return console.error('Autocomplete failed:', error)
        await explain(interaction as Replyable, error).catch((failure: Error) => console.error('Couldn’t reply:', failure.message))
      }
    },

    openMessage(event: StoredEvent) {
      const link = linkTo('Open on the site', eventUrl(event.id))
      const lines = [title(event)]
      if (event.details) lines.push(details(event))
      lines.push('', 'When are you free? Add your days and times, and the organizer picks what works for the most people.')
      return { content: lines.join('\n') + link.text, components: [row(joinButton(event), ...link.buttons)], allowedMentions: { parse: [] } }
    },

    finalMessage(event: StoredEvent) {
      const start = event.finalStart!
      const free = schedule(event, store.replies(event.id)).freeAt(start).length
      const lines = [`${title(event)} is set for ${stamp(start)}, ${stamp(start, 'R')}.`, `${count(free, 'person', 'people')} can make it.`]
      return { content: lines.join('\n'), components: [], allowedMentions: { parse: [] } }
    },
  }
}

