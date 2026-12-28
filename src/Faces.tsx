import { useState } from 'react'
import type { Reply } from '../shared/types.ts'
import { availability } from './format.ts'

const initials = (name: string) => name.trim().split(/\s+/).slice(0, 2).map((word) => [...word][0]!.toUpperCase()).join('')

/** Skins from before 2014 often have a solid outer layer, which the game leaves off. */
function hidesFace(skin: HTMLImageElement): boolean {
  if (skin.naturalHeight !== 32) return false
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 32
  const context = canvas.getContext('2d')!
  context.drawImage(skin, 32, 0, 32, 16, 0, 0, 32, 16)
  const { data } = context.getImageData(0, 0, 32, 16)
  return data.every((value, i) => i % 4 !== 3 || value >= 128)
}

/** The player's head when there is a Minecraft name, then their Discord picture, then their initials. */
function Picture({ reply }: { reply: Reply }) {
  const [failed, setFailed] = useState(0)
  const [outer, setOuter] = useState(false)
  const sources = [
    // The name is only there so that a rename isn't hidden by the browser's cache.
    reply.minecraft && { skin: true, src: `/api/heads/${reply.id}?${reply.minecraft}` },
    reply.avatar && { skin: false, src: reply.avatar },
  ].filter((source) => !!source)
  const source = sources[failed]
  if (!source) return <span className="face">{initials(reply.name)}</span>
  const image = { src: source.src, alt: '', loading: 'lazy', draggable: false } as const
  return (
    <span className={source.skin ? 'face skin' : 'face'}>
      <img {...image} onError={() => setFailed(failed + 1)} onLoad={(e) => source.skin && setOuter(!hidesFace(e.currentTarget))} />
      {/* The same skin again, moved to its outer layer: hair, hats and helmets. */}
      {source.skin && outer && <img {...image} />}
    </span>
  )
}

export const Face = ({ reply }: { reply: Reply }) => <Picture key={`${reply.minecraft} ${reply.avatar}`} reply={reply} />

/** Overlapping faces, as decoration next to a count. */
export const FaceRow = ({ replies, max }: { replies: Reply[]; max: number }) => (
  <span className="faces" aria-hidden="true" title={replies.map((r) => r.name).join(', ')}>
    {replies.slice(0, max).map((reply) => <Face key={reply.id} reply={reply} />)}
  </span>
)

const MOST = 12

/** Everyone who can come, with the times of whoever is being pointed at. */
export function Attendees({ replies, timeZone }: { replies: Reply[]; timeZone: string }) {
  const [id, setId] = useState<string | null>(null)
  const shown = replies.find((r) => r.id === id) ?? replies[0]
  if (!shown) return null
  // Room for the longest answer, so the page doesn't jump from face to face.
  const lines = Math.max(...replies.map((r) => Math.min(2, availability(r, timeZone).length)))
  const faces = replies.length > MOST ? replies.slice(0, MOST - 1) : replies
  return (
    <div className="attendees">
      <div className="faces" role="group" aria-label="People who can come">
        {faces.map((reply) => {
          const show = () => setId(reply.id)
          return (
            <button key={reply.id} type="button" aria-label={reply.name} aria-pressed={reply === shown} onPointerEnter={show} onFocus={show} onClick={show}>
              <Face reply={reply} />
            </button>
          )
        })}
        {replies.length > faces.length && <a href="#replies" className="face" aria-label="See everyone">+{replies.length - faces.length}</a>}
      </div>
      <div className="shown" aria-live="polite" style={{ minHeight: 26 + lines * 50 }}>
        <strong>{shown.name}</strong>
        <Times reply={shown} timeZone={timeZone} most={2} />
      </div>
    </div>
  )
}

/** When someone is free, on the organizer's clock. */
export function Times({ reply, timeZone, most }: { reply: Reply; timeZone: string; most: number }) {
  const groups = availability(reply, timeZone)
  if (!groups.length) return <span className="times">No days work</span>
  const rest = groups.slice(most)
  const lines = (part: typeof groups) => part.map(({ days, hours }) => <span key={hours}>{days}<small>{hours}</small></span>)
  return (
    <span className="times">
      {lines(groups.slice(0, most))}
      {rest.length > 0 && <details><summary>{rest.length} more</summary>{lines(rest)}</details>}
    </span>
  )
}
