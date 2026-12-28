import { ApplicationIntegrationType, InteractionContextType, SlashCommandBuilder, type SlashCommandStringOption } from 'discord.js'
import { LIMITS } from '../shared/types.ts'

const eventOption = (option: SlashCommandStringOption) =>
  option.setName('event').setDescription('Which event').setRequired(true).setAutocomplete(true)
const zoneOption = (option: SlashCommandStringOption) =>
  option.setName('timezone').setDescription('Your city or time zone, such as Chicago or CET').setAutocomplete(true)

export const commands = [
  new SlashCommandBuilder()
    .setName('event')
    .setDescription('Find a time that works for everyone')
    .setContexts(InteractionContextType.Guild)
    .setIntegrationTypes(ApplicationIntegrationType.GuildInstall)
    .addSubcommand((sub) => sub.setName('list').setDescription('Events in this server'))
    .addSubcommand((sub) => sub.setName('info').setDescription('Details and status of an event').addStringOption(eventOption))
    .addSubcommand((sub) =>
      sub.setName('join').setDescription('Say which days and times you’re free').addStringOption(eventOption).addStringOption(zoneOption),
    )
    .addSubcommand((sub) =>
      sub
        .setName('setup')
        .setDescription('Save your time zone, usual free time and Minecraft username')
        .addStringOption(zoneOption)
        .addStringOption((option) =>
          option.setName('minecraft').setDescription('Your Minecraft Java username').setMinLength(3).setMaxLength(16),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName('create')
        .setDescription('Start an event and finish it on the site (admins and event managers)')
        .addStringOption((option) => option.setName('name').setDescription('Event name').setRequired(true).setMaxLength(LIMITS.title))
        .addStringOption((option) => option.setName('details').setDescription('What people should know').setMaxLength(LIMITS.details)),
    )
    .toJSON(),
]
