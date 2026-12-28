import { createApp } from './app.ts'
import { startBot, type Bot } from './bot.ts'
import { config } from './config.ts'
import { openDatabase } from './db.ts'
import { createStore } from './store.ts'

/** Survives module reloads in development, so an edit doesn't leave two bots answering. */
const shared = globalThis as { eeventBot?: Promise<Bot | null> }

export function boot() {
  const store = createStore(openDatabase(config.databasePath))
  let bot: Bot | null = null

  const previous = shared.eeventBot
  shared.eeventBot = (async () => {
    await (await previous)?.stop()
    if (!config.botToken) {
      console.log('Discord bot is off: DISCORD_BOT_TOKEN isn’t set')
      return null
    }
    try {
      bot = await startBot(store, config)
    } catch (error) {
      // The site works without the bot, so keep serving.
      console.error('Discord bot didn’t start:', (error as Error).message)
    }
    return bot
  })()

  return createApp({ store, config, bot: () => bot })
}
