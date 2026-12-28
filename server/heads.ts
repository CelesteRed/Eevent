const HOUR = 3_600_000
const MOST = 500
const AT_ONCE = 4

/**
 * Fetches players' skins from Mojang, for the browser to crop to the face. Going through this
 * server means no avatar site learns who is replying to what.
 */
export function createHeads(get: typeof fetch = fetch) {
  const known = new Map<string, { skin: Promise<Uint8Array<ArrayBuffer> | null>; until: number }>()
  const waiting: (() => void)[] = []
  let busy = 0

  const ask = async (url: string) => {
    const res = await get(url, { signal: AbortSignal.timeout(5000) })
    if (res.status === 404 || res.status === 204) return null
    if (!res.ok) throw new Error(`Mojang answered ${res.status}`)
    return res
  }

  async function load(name: string): Promise<Uint8Array<ArrayBuffer> | null> {
    // A big event asks for hundreds of faces at once, and Mojang limits how fast it answers.
    if (busy >= AT_ONCE) await new Promise<void>((resolve) => waiting.push(resolve))
    else busy++
    try {
      const found = await ask(`https://api.minecraftservices.com/minecraft/profile/lookup/name/${encodeURIComponent(name)}`)
      const player = (await found?.json()) as { id: string } | undefined
      const profile = player && (await ask(`https://sessionserver.mojang.com/session/minecraft/profile/${encodeURIComponent(player.id)}`))
      const { properties = [] } = ((await profile?.json()) ?? {}) as { properties?: { name: string; value: string }[] }
      const packed = properties.find((p) => p.name === 'textures')?.value
      const url = packed && (JSON.parse(Buffer.from(packed, 'base64').toString()) as { textures?: { SKIN?: { url: string } } }).textures?.SKIN?.url
      const texture = url && /^https?:\/\/textures\.minecraft\.net\/texture\/([0-9a-f]+)$/.exec(url)?.[1]
      const image = texture && (await ask(`https://textures.minecraft.net/texture/${texture}`))
      return image ? new Uint8Array(await image.arrayBuffer()) : null
    } finally {
      const next = waiting.shift()
      if (next) next()
      else busy--
    }
  }

  return function skin(name: string): Promise<Uint8Array<ArrayBuffer> | null> {
    const key = name.toLowerCase()
    const cached = known.get(key)
    if (cached && cached.until > Date.now()) return cached.skin
    if (known.size >= MOST) known.delete(known.keys().next().value!)
    const entry = {
      until: Date.now() + HOUR,
      skin: load(name).catch((error: Error) => {
        console.error('Couldn’t get a Minecraft skin:', error.message)
        entry.until = Date.now() + 60_000
        return null
      }),
    }
    known.set(key, entry)
    return entry.skin
  }
}
