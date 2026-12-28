import assert from 'node:assert/strict'
import { test } from 'node:test'
import { addDays, addMonths, dayRange, daysInMonth, isDay, weekday } from '../shared/days.ts'

test('rejects dates that do not exist', () => {
  assert.equal(isDay('2027-02-28'), true)
  assert.equal(isDay('2027-02-29'), false)
  assert.equal(isDay('2027-13-01'), false)
  assert.equal(isDay('2027-1-1'), false)
  assert.equal(isDay(null), false)
})

test('arithmetic crosses months, years and daylight saving', () => {
  assert.equal(addDays('2026-12-31', 1), '2027-01-01')
  assert.equal(addMonths('2026-12', 1), '2027-01')
  assert.equal(addMonths('2027-01', -1), '2026-12')
  assert.equal(dayRange('2027-03-12', '2027-03-16').length, 5)
  assert.deepEqual(dayRange('2027-01-03', '2027-01-01'), ['2027-01-01', '2027-01-02', '2027-01-03'])
  assert.equal(daysInMonth('2028-02').length, 29)
  assert.equal(weekday('2027-01-01'), 5)
})

