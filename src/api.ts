import type { EventSetup, EventSummary, EventView, OrganizerView, Profile, Reply, ReplyInput, Session } from '../shared/types.ts'

export class ApiError extends Error {
  status: number
  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}

async function request<T>(method: string, path: string, options: { body?: unknown; token?: string } = {}): Promise<T> {
  const headers: Record<string, string> = {}
  if (options.body !== undefined) headers['Content-Type'] = 'application/json'
  if (options.token) headers.Authorization = `Bearer ${options.token}`

  let res: Response
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers,
      ...(options.body !== undefined && { body: JSON.stringify(options.body) }),
    })
  } catch {
    throw new ApiError('Can’t reach the server. Check your connection and try again.', 0)
  }
  const data = await res.json().catch(() => null)
  if (!res.ok || data === null) throw new ApiError(data?.error ?? 'The server hit an error. Try again.', res.status)
  return data as T
}

type Announced = 'sent' | 'failed' | null
export type Preferences = Partial<Pick<Profile, 'theme' | 'accent' | 'timeZone' | 'minecraft' | 'usual'>>

export const getSession = () => request<Session>('GET', '/me')
export const savePreferences = (body: Preferences) => request<Profile>('PATCH', '/me', { body })
export const deleteAccount = () => request<{ ok: true }>('DELETE', '/me')
export const logOut = () => request<{ ok: true }>('POST', '/auth/logout', { body: {} })
export const getMyEvents = () => request<EventSummary[]>('GET', '/me/events')

export const createEvent = (body: EventSetup & { serverId: string | null }) =>
  request<{ id: string; key: string }>('POST', '/events', { body })
export const getEvent = (id: string) => request<EventView>('GET', `/events/${id}`)

export const getMyReply = (id: string, token?: string) =>
  request<{ reply: Reply | null }>('GET', `/events/${id}/replies/mine`, { token })
export const saveReply = (id: string, body: ReplyInput, token?: string) =>
  request<{ token: string | null; reply: Reply }>('PUT', `/events/${id}/replies/mine`, { token, body })

// The key may be empty: a logged-in organizer is recognized by their session instead.
export const getOrganizer = (id: string, token: string) => request<OrganizerView>('GET', `/events/${id}/organizer`, { token })
export const updateEvent = (id: string, token: string, body: EventSetup) =>
  request<{ event: OrganizerView; announced: Announced }>('PUT', `/events/${id}/organizer`, { token, body })
export const setFinal = (id: string, token: string, start: number | null) =>
  request<{ event: OrganizerView; announced: Announced }>('PUT', `/events/${id}/organizer/final`, { token, body: { start } })
export const removeReply = (id: string, token: string, reply: string) =>
  request<OrganizerView>('DELETE', `/events/${id}/organizer/replies/${reply}`, { token })
export const deleteEvent = (id: string, token: string) => request<{ ok: true }>('DELETE', `/events/${id}/organizer`, { token })
