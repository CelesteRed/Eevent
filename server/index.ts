import { serve } from '@hono/node-server'
import { serveStatic } from '@hono/node-server/serve-static'
import { secureHeaders } from 'hono/secure-headers'
import { Hono } from 'hono'
import { boot } from './boot.ts'
import { config } from './config.ts'

const server = new Hono()

server.use(
  secureHeaders({
    contentSecurityPolicy: {
      defaultSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'"],
      imgSrc: ["'self'", 'data:', 'https://cdn.discordapp.com'],
      frameAncestors: ["'none'"],
    },
  }),
)
server.route('/', boot())
server.use('/*', serveStatic({ root: './dist' }))
server.get('/*', serveStatic({ path: './dist/index.html' }))

serve({ fetch: server.fetch, port: config.port, hostname: config.host }, () => console.log(`Eevent is running on http://localhost:${config.port}`))
