import { UserError } from './parse.ts'

/**
 * Checks a Java Edition username against Mojang and returns its proper capitalization.
 * This catches typos. It doesn't prove the account belongs to the person who typed it.
 */
export async function lookupMinecraft(name: string): Promise<string> {
  let res: Response
  try {
    res = await fetch(`https://api.minecraftservices.com/minecraft/profile/lookup/name/${encodeURIComponent(name)}`, {
      signal: AbortSignal.timeout(4000),
    })
  } catch {
    return name // Mojang being down shouldn't stop anyone from saving.
  }
  if (res.status === 404) throw new UserError(400, `No Minecraft Java account is named ${name}.`)
  const body = res.ok ? ((await res.json().catch(() => null)) as { name?: string } | null) : null
  return body?.name ?? name
}
