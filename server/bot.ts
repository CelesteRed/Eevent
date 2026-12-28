import { Client, Events, GatewayIntentBits, OAuth2Scopes, PermissionFlagsBits, Routes } from 'discord.js'
import { commands } from './bot-commands.ts'
import { canManage, createHandlers } from './bot-handlers.ts'
import type { Config } from './config.ts'
import { lookupMinecraft } from './minecraft.ts'
import type { Store, StoredEvent } from './store.ts'

const ACCESS_MS = 60_000
export type Access = 'manage' | 'member' | null
export type Announcement = 'sent' | 'failed' | null

export type Bot = Awaited<ReturnType<typeof startBot>>

export async function startBot(store: Store, config: Config) {
  const client = new Client({ intents: [GatewayIntentBits.Guilds] })
  const handlers = createHandlers({ store, config, minecraft: lookupMinecraft })

  client.on(Events.InteractionCreate, (interaction) => void handlers.handle(interaction))
  client.on(Events.Error, (error) => console.error('Discord connection error:', error.message))

  const ready = new Promise<Client<true>>((resolve) => client.once(Events.ClientReady, resolve))
  try {
    await client.login(config.botToken!)
  } catch (error) {
    await client.destroy()
    throw error
  }
  const { application, user } = await ready
  await client.rest.put(Routes.applicationCommands(application.id), { body: commands })
  console.log(`Discord bot is online as ${user.username}, in ${client.guilds.cache.size} server(s)`)

  const known = new Map<string, { access: Access; until: number }>()

  /** What someone may do in a server, checked with Discord and remembered for a minute. */
  async function access(guildId: string, userId: string): Promise<Access> {
    const guild = client.guilds.cache.get(guildId)
    if (!guild) return null
    const key = `${guildId}:${userId}`
    const cached = known.get(key)
    if (cached && cached.until > Date.now()) return cached.access
    let result: Access = null
    try {
      // Forced, because without the members intent a cached member's roles never update.
      const member = await guild.members.fetch({ user: userId, force: true })
      result = canManage(member.permissions) ? 'manage' : 'member'
    } catch (error) {
      const unknownMember = (error as { code?: number }).code === 10007
      if (!unknownMember) {
        console.error('Couldn’t check server access:', (error as Error).message)
        return null
      }
    }
    if (known.size > 5000) known.clear()
    known.set(key, { access: result, until: Date.now() + ACCESS_MS })
    return result
  }

  async function post(event: StoredEvent, message: ReturnType<typeof handlers.openMessage> | ReturnType<typeof handlers.finalMessage>): Promise<Announcement> {
    if (!event.channelId) return null
    try {
      const channel = await client.channels.fetch(event.channelId)
      if (!channel?.isSendable()) return 'failed'
      await channel.send(message)
      return 'sent'
    } catch (error) {
      console.error('Couldn’t post in Discord:', (error as Error).message)
      return 'failed'
    }
  }

  return {
    access,
    guildName: (id: string): string | undefined => client.guilds.cache.get(id)?.name,
    announceOpen: (event: StoredEvent) => post(event, handlers.openMessage(event)),
    announceFinal: (event: StoredEvent) => post(event, handlers.finalMessage(event)),
    inviteUrl: client.generateInvite({
      scopes: [OAuth2Scopes.Bot, OAuth2Scopes.ApplicationsCommands],
      permissions: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.SendMessagesInThreads],
    }),
    stop: () => client.destroy(),
  }
}
