import assert from 'node:assert/strict'
import { test } from 'node:test'
import { accentVars, contrast, hexToHsv, hsvToHex, parseHex, type Hex } from '../src/color.ts'

test('reads the ways people write a color', () => {
  assert.equal(parseHex('d97fff'), '#d97fff')
  assert.equal(parseHex(' #D97FFF '), '#d97fff')
  assert.equal(parseHex('#abc'), '#aabbcc')
  for (const bad of ['', '#12', 'red', '#12345g', '1234567']) assert.equal(parseHex(bad), null)
})

const samples: Hex[] = []
for (const r of ['00', '33', '7f', 'cc', 'ff']) for (const g of ['00', '33', '7f', 'cc', 'ff']) for (const b of ['00', '33', '7f', 'cc', 'ff']) samples.push(`#${r}${g}${b}`)

test('converts to hue, saturation and brightness and back without drift', () => {
  for (const hex of samples) assert.equal(hsvToHex(hexToHsv(hex)), hex)
  assert.deepEqual(hexToHsv('#ff0000'), { h: 0, s: 1, v: 1 })
})

test('any custom color stays visible, with readable text on it', () => {
  for (const hex of samples) {
    const vars = accentVars(hex) as Record<string, Hex>
    for (const [theme, tile] of [['light', '#f2f2f4'], ['dark', '#26262b']] as const) {
      assert.ok(contrast(vars[`--custom-${theme}`]!, tile) >= 1.5, `${hex} on ${theme}`)
      assert.ok(contrast(vars[`--custom-${theme}`]!, vars[`--on-custom-${theme}`]!) >= 4.5, `text on ${hex}, ${theme}`)
    }
  }
  assert.equal(accentVars('#d97fff')['--custom-light'], '#d97fff')
  assert.equal(accentVars('#d97fff')['--custom-dark'], '#d97fff')
})
