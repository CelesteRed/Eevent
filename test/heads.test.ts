import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createHeads } from '../server/heads.ts'

const textures = (url: string) => ({ properties: [{ name: 'textures', value: Buffer.from(JSON.stringify({ textures: { SKIN: { url } } })).toString('base64') }] })

test('finds a skin, remembers it, and only fetches from Mojang', async () => {
  const seen: string[] = []
  let busy = 0
  let most = 0
  const skin = createHeads((async (input: string) => {
    seen.push(input)
    most = Math.max(most, ++busy)
    await new Promise((resolve) => setTimeout(resolve, 1))
    busy--
    if (input.includes('/name/')) return input.endsWith('Nobody') ? new Response(null, { status: 404 }) : Response.json({ id: input.split('/').at(-1) })
    if (input.includes('/session/')) return Response.json(textures(input.endsWith('Evil') ? 'http://evil.test/texture/ab' : 'http://textures.minecraft.net/texture/ab12'))
    return new Response(new Uint8Array([7]))
  }) as typeof fetch)

  assert.deepEqual([...(await skin('Ana'))!], [7])
  assert.equal(seen.at(-1), 'https://textures.minecraft.net/texture/ab12')
  await skin('ana')
  assert.equal(seen.length, 3)
  assert.equal(await skin('Nobody'), null)
  assert.equal(await skin('Evil'), null)
  assert.equal(seen.some((url) => url.includes('evil.test')), false)
  await Promise.all(Array.from({ length: 30 }, (_, i) => skin(`Player${i}`)))
  assert.equal(most, 4)
})
