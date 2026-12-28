import assert from 'node:assert/strict'
import { test } from 'node:test'
import { dayChart, guestDays, schedule } from '../shared/schedule.ts'
import type { DayHours, Reply } from '../shared/types.ts'
import { offsetLabel, parseZone, searchZones, toInstant, toLocal } from '../shared/zones.ts'

const NY = 'America/New_York'
const h = (hours: number) => hours * 60
const reply = (name: string, timeZone: string, times: DayHours[]): Reply => ({
  id: name, name, timeZone, times, minecraft: null, discord: null, avatar: null,
})
const event = (days: string[], from = 9, to = 23, duration = 60) => ({
  days, hours: { from: h(from), to: h(to) }, duration, timeZone: NY,
})
const utc = (iso: string) => Date.parse(iso)

test('converts local readings to instants, including around clock changes', () => {
  assert.equal(toInstant('2027-01-09', h(19), NY), utc('2027-01-10T00:00Z'))
  assert.equal(toInstant('2027-07-09', h(19), NY), utc('2027-07-09T23:00Z'))
  assert.equal(toInstant('2027-01-09', h(25), NY), utc('2027-01-10T06:00Z'))
  assert.equal(toInstant('2027-01-09', h(9), 'Asia/Kolkata'), utc('2027-01-09T03:30Z'))
  // Clocks go forward in New York at 2 AM on 14 March 2027, and back on 7 November.
  assert.equal(toInstant('2027-03-14', h(1), NY), utc('2027-03-14T06:00Z'))
  assert.equal(toInstant('2027-03-14', h(3), NY), utc('2027-03-14T07:00Z'))
  assert.equal(toInstant('2027-11-07', h(3), NY), utc('2027-11-07T08:00Z'))
  assert.deepEqual(toLocal(utc('2027-01-10T00:00Z'), 'Asia/Tokyo'), { day: '2027-01-10', minutes: h(9) })
})

test('finds the overlap across New York, Berlin and Tokyo', () => {
  // 7 to 11 AM in New York is 1 to 5 PM in Berlin and 9 PM to 1 AM in Tokyo.
  const result = schedule(event(['2027-01-09'], 6, 23, 120), [
    reply('Ana', NY, [{ day: '2027-01-09', from: h(7), to: h(12) }]),
    reply('Bea', 'Europe/Berlin', [{ day: '2027-01-09', from: h(12), to: h(17) }]),
    reply('Kei', 'Asia/Tokyo', [{ day: '2027-01-09', from: h(20), to: h(25) }]),
  ])
  const best = result.best[0]!
  assert.deepEqual(best.free, [0, 1, 2])
  assert.equal(best.start, toInstant('2027-01-09', h(7), NY))
  assert.equal(best.lastStart, toInstant('2027-01-09', h(9), NY))
  assert.equal(best.end, toInstant('2027-01-09', h(11), NY))
  assert.equal(result.peak.get('2027-01-09'), 3)
})

test('same clock hours in far zones are not an overlap', () => {
  const evening = { day: '2027-01-09', from: h(18), to: h(22) }
  const { best } = schedule(event(['2027-01-09']), [reply('Ana', NY, [evening]), reply('Kei', 'Asia/Tokyo', [evening])])
  assert.equal(best[0]!.free.length, 1)
})

test('people must be free for the whole event, and touching spans count as one', () => {
  const split = [{ day: '2027-01-09', from: h(20), to: h(24) }, { day: '2027-01-10', from: 0, to: h(2) }]
  const long = event(['2027-01-09'], 20, 26, 300)
  assert.equal(schedule(long, [reply('Ana', NY, split)]).best[0]!.free.length, 1)
  assert.equal(schedule(long, [reply('Ana', NY, split.slice(0, 1))]).best.length, 0)
})

test('ranks by people, then room to move, then date; skips the past; one per day', () => {
  const replies = [
    reply('Ana', NY, [
      { day: '2027-01-09', from: h(18), to: h(19) }, { day: '2027-01-10', from: h(18), to: h(22) }, { day: '2027-01-11', from: h(18), to: h(22) },
    ]),
    reply('Bo', NY, [{ day: '2027-01-11', from: h(20), to: h(22) }]),
  ]
  const e = event(['2027-01-09', '2027-01-10', '2027-01-11'])
  assert.deepEqual(schedule(e, replies).best.map((o) => o.day), ['2027-01-11', '2027-01-10', '2027-01-09'])
  const later = schedule(e, replies, toInstant('2027-01-11', 0, NY)).best
  assert.deepEqual(later.map((o) => o.day), ['2027-01-11'])
})

test('offers guests the dates that fall on their own calendar', () => {
  const e = event(['2027-01-09'])
  assert.deepEqual(guestDays(e, NY), ['2027-01-09'])
  assert.deepEqual(guestDays(e, 'Europe/Berlin'), ['2027-01-09'])
  assert.deepEqual(guestDays(e, 'America/Los_Angeles'), ['2027-01-09'])
  assert.ok(guestDays(e, 'Asia/Tokyo').includes('2027-01-10'))
  // 6 to 11 PM in New York is only ever the next day in Tokyo.
  assert.deepEqual(guestDays(event(['2027-01-09'], 18, 23), 'Asia/Tokyo'), ['2027-01-10'])
  // Only reachable at night: still offered rather than silently dropped.
  assert.deepEqual(guestDays(event(['2027-01-09'], 19, 22), 'Europe/Berlin'), ['2027-01-10'])
})

test('charts one day by time zone, merging zones whose clocks agree', () => {
  const span = [{ day: '2027-01-09', from: h(9), to: h(10) }]
  const chart = dayChart(event(['2027-01-09'], 9, 12), [
    reply('Ana', NY, span), reply('Bo', 'America/Toronto', span), reply('Cy', 'America/Los_Angeles', [{ day: '2027-01-09', from: h(6), to: h(9) }]),
  ], '2027-01-09')
  assert.equal(chart.columns.length, 6)
  assert.deepEqual(chart.rows.map((r) => [r.zones, r.free]), [
    [['America/Los_Angeles'], [1, 1, 1, 1, 1, 1]],
    [[NY, 'America/Toronto'], [2, 2, 0, 0, 0, 0]],
  ])
  assert.deepEqual(chart.free.map((f) => f.length), [3, 3, 1, 1, 1, 1])
})

test('understands the time zones people type', () => {
  assert.equal(searchZones('new york')[0], NY)
  assert.equal(searchZones('PST')[0], 'America/Los_Angeles')
  assert.equal(searchZones('europe/paris')[0], 'Europe/Paris')
  assert.equal(searchZones('são paulo')[0], 'America/Sao_Paulo')
  assert.equal(searchZones('Sydney')[0], 'Australia/Sydney')
  assert.deepEqual(searchZones('zzzz'), [])
  assert.equal(parseZone('Mars/Olympus'), null)
  assert.equal(parseZone('Asia/Calcutta'), 'Asia/Kolkata')
  assert.equal(parseZone('Asia/Kolkata'), 'Asia/Kolkata')
  assert.equal(searchZones('kyiv')[0], 'Europe/Kyiv')
  assert.equal(offsetLabel('Asia/Kolkata', utc('2027-01-01')), 'UTC+5:30')
  assert.equal(offsetLabel(NY, utc('2027-01-01')), 'UTC-5')
})

test('counts at every start agree with checking each person directly', () => {
  const zones = [NY, 'Europe/Berlin', 'Asia/Tokyo', 'Australia/Sydney', 'Asia/Kolkata']
  let seed = 7
  const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n
  const days = ['2027-03-12', '2027-03-13', '2027-03-14', '2027-03-27', '2027-03-28'] // both spring clock changes
  for (let round = 0; round < 40; round++) {
    const e = event(days, random(12), 14 + random(20), [30, 60, 180][random(3)])
    const replies = Array.from({ length: 6 }, (_, i) =>
      reply(`P${i}`, zones[random(5)]!, days.filter(() => random(3)).map((day) => {
        const from = random(48) * 30
        return { day, from, to: from + 30 + random(47) * 30 }
      })))
    const { starts, best, freeAt } = schedule(e, replies)
    for (const s of starts) assert.equal(s.count, freeAt(s.start).length)
    assert.equal(best[0]?.free.length ?? 0, Math.max(0, ...starts.map((s) => s.count)))
    for (const o of best) {
      for (const s of starts) if (s.start >= o.start && s.start <= o.lastStart) assert.deepEqual(freeAt(s.start), o.free)
    }
  }
})

test('stays quick at the size limits', () => {
  const days = Array.from({ length: 180 }, (_, i) => new Date(utc('2027-01-01') + i * 86_400_000).toISOString().slice(0, 10))
  const zones = [NY, 'Europe/Berlin', 'Asia/Tokyo', 'Australia/Sydney']
  const replies = Array.from({ length: 500 }, (_, i) =>
    reply(`P${i}`, zones[i % 4]!, days.map((day) => ({ day, from: h(8), to: h(23) }))))
  const before = process.cpuUsage()
  schedule(event(days), replies)
  const { user, system } = process.cpuUsage(before)
  const took = (user + system) / 1000
  assert.ok(took < 1500, `took ${took} ms of CPU time`)
})
