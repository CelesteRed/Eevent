try {
  // Values already in the environment win over the file.
  process.loadEnvFile('.env')
} catch {
  // No .env. The site still works, without Discord.
}

const env = process.env
const port = Number(env.PORT ?? 3000)

export const config = {
  port,
  /** Set to 127.0.0.1 behind a reverse proxy. Unset listens everywhere. */
  host: env.HOST || undefined,
  databasePath: env.DATABASE_PATH ?? 'data/eevent.db',
  publicUrl: (env.PUBLIC_URL || `http://localhost:${port}`).replace(/\/$/, ''),
  clientId: env.DISCORD_CLIENT_ID || null,
  clientSecret: env.DISCORD_CLIENT_SECRET || null,
  botToken: env.DISCORD_BOT_TOKEN || null,
}
export type Config = typeof config
