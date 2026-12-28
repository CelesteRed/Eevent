import { Hono, type Context } from 'hono'
import { deleteCookie, getCookie, setCookie } from 'hono/cookie'
import type { Config } from './config.ts'
import { newSecret, type Store } from './store.ts'

const API = 'https://discord.com/api/v10'
const SESSION = 'eevent_session'
const STATE = 'eevent_login'

export const currentUser = (c: Context, store: Store) => store.sessionUser(getCookie(c, SESSION))

/** Log in with Discord, using the OAuth2 authorization code flow. */
export function authRoutes(store: Store, config: Config) {
  const redirectUri = `${config.publicUrl}/api/auth/callback`
  // Lax cookies aren't sent on cross-site POST, PUT or DELETE, which is what guards those routes.
  const cookie = { httpOnly: true, sameSite: 'Lax', secure: config.publicUrl.startsWith('https:'), path: '/' } as const
  const app = new Hono()

  app.get('/login', (c) => {
    if (!config.clientId || !config.clientSecret) return c.redirect('/logged-in?error=off')
    const state = newSecret()
    setCookie(c, STATE, state, { ...cookie, maxAge: 600 })
    const query = new URLSearchParams({
      client_id: config.clientId, response_type: 'code', redirect_uri: redirectUri, scope: 'identify guilds', state, prompt: 'none',
    })
    return c.redirect(`https://discord.com/oauth2/authorize?${query}`)
  })

  app.get('/callback', async (c) => {
    const expected = getCookie(c, STATE)
    deleteCookie(c, STATE, cookie)
    const { code, state } = c.req.query()
    if (!code) return c.redirect('/logged-in?error=cancelled')
    if (!expected || state !== expected) return c.redirect('/logged-in?error=expired')
    try {
      const signal = AbortSignal.timeout(10_000)
      const token = await json<{ access_token: string }>(
        fetch(`${API}/oauth2/token`, {
          method: 'POST',
          signal,
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
            Authorization: `Basic ${Buffer.from(`${config.clientId}:${config.clientSecret}`).toString('base64')}`,
          },
          body: new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: redirectUri }),
        }),
      )
      const headers = { Authorization: `Bearer ${token.access_token}` }
      const [user, guilds] = await Promise.all([
        json<{ id: string; username: string; global_name: string | null; avatar: string | null }>(fetch(`${API}/users/@me`, { headers, signal })),
        json<{ id: string }[]>(fetch(`${API}/users/@me/guilds`, { headers, signal })),
      ])
      store.saveUser(
        { id: user.id, name: user.global_name ?? user.username, username: user.username, avatar: user.avatar },
        guilds.map((guild) => guild.id),
      )
      // The Discord token has done its job and isn't kept.
      setCookie(c, SESSION, store.startSession(user.id), { ...cookie, maxAge: 30 * 86_400 })
      return c.redirect('/logged-in')
    } catch (error) {
      console.error('Discord login failed:', (error as Error).message)
      return c.redirect('/logged-in?error=failed')
    }
  })

  app.post('/logout', (c) => {
    const token = getCookie(c, SESSION)
    if (token) store.endSession(token)
    deleteCookie(c, SESSION, cookie)
    return c.json({ ok: true })
  })

  return app
}

async function json<T>(request: Promise<Response>): Promise<T> {
  const res = await request
  if (!res.ok) throw new Error(`Discord answered ${res.status}`)
  return (await res.json()) as T
}
