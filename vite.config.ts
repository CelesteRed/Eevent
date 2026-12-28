import { getRequestListener } from '@hono/node-server'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'

/** Serves the API and runs the bot inside the Vite dev server, so development is one process on one port. */
function api(): Plugin {
  return {
    name: 'eevent-api',
    configureServer(server) {
      const load = () => server.ssrLoadModule('/server/dev.ts')
      server.httpServer?.once('listening', () => {
        load().catch((error) => server.config.logger.error(String(error.stack ?? error)))
      })
      server.middlewares.use(async (req, res, next) => {
        if (!req.url?.startsWith('/api/')) return next()
        try {
          await getRequestListener((await load()).app.fetch)(req, res)
        } catch (error) {
          next(error)
        }
      })
    },
  }
}

export default defineConfig({
  plugins: [react(), api()],
  // Discord only redirects logins to the exact address it was given, so the port can't drift.
  server: { port: 5173, strictPort: true },
})
