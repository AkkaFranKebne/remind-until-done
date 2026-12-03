import * as fc from 'fast-check'
import { formatCountdown, formatSpan, nextAt, toMinute } from './dates'

/*
 * Property tests (fast-check, decision 103): each test states a rule that must hold for every
 * input, and fast-check tries many random ones, then shrinks a failure to the smallest input
 * that breaks it. A failure prints that input and a seed: `fc.assert(..., { seed })` replays it.
 *
 * CI runs this file once more in Europe/Stockholm (TEST_TZ, ci.yml), where clocks change; in
 * UTC they never do. Random moments almost never land in the hour around a change, so the
 * date rules also try moments near the real changes on purpose.
 */

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

const moment = fc.date({
  min: new Date('2000-01-01T00:00:00Z'),
  max: new Date('2100-01-01T00:00:00Z'),
  noInvalidDate: true,
})
// 2026's clock changes in Stockholm (CI's second zone) and New York, to the minute.
const CLOCK_CHANGES = [
  '2026-03-29T01:00:00Z',
  '2026-10-25T01:00:00Z',
  '2026-03-08T07:00:00Z',
  '2026-11-01T06:00:00Z',
].map((t) => Date.parse(t))
const nearClockChange = fc
  .tuple(fc.constantFrom(...CLOCK_CHANGES), fc.integer({ min: -3 * HOUR, max: 3 * HOUR }))
  .map(([t, offset]) => new Date(t + offset))
const anyMoment = fc.oneof(moment, nearClockChange)
const span = fc.integer({ min: -DAY, max: 400 * DAY })

/** Reads "2 d 4 h", "10 h 30 min" or "45 min" back into milliseconds. */
function parseSpan(text: string): number {
  let ms = 0
  for (const [, n, unit] of text.matchAll(/(\d+) (d|h|min)/g)) {
    ms += Number(n) * (unit === 'd' ? DAY : unit === 'h' ? HOUR : MINUTE)
  }
  return ms
}

test('toMinute cuts off the seconds and nothing more, also in the hour that happens twice', () => {
  fc.assert(
    fc.property(anyMoment, (d) => {
      const cut = toMinute(d).getTime()
      expect(cut % MINUTE).toBe(0)
      expect(cut).toBeLessThanOrEqual(d.getTime())
      expect(d.getTime() - cut).toBeLessThan(MINUTE)
    }),
    { numRuns: 500 },
  )
})

test('toMinute keeps the second 02:30 when Stockholm’s clocks go back (25 Oct 2026)', () => {
  // 01:30:45 UTC is 02:30:45 the second time round in Stockholm.
  expect(toMinute(new Date('2026-10-25T01:30:45Z')).toISOString()).toBe('2026-10-25T01:30:00.000Z')
})

test('formatSpan never looks like a time of day, and is never a whole unit off', () => {
  fc.assert(
    fc.property(span, (ms) => {
      const text = formatSpan(ms)
      expect(text).not.toMatch(/\d:\d/)
      const left = Math.max(0, ms)
      const shown = parseSpan(text)
      expect(shown).toBeLessThanOrEqual(left)
      // Minutes drop once there are days, so from a day it can be up to an hour off.
      expect(left - shown).toBeLessThan(left >= DAY ? HOUR : MINUTE)
    }),
    { numRuns: 500 },
  )
})

test('formatCountdown: under an hour a mm:ss clock, from an hour units', () => {
  fc.assert(
    fc.property(span, (ms) => {
      const text = formatCountdown(ms)
      const clock = /^[0-5]\d:[0-5]\d$/.test(text)
      expect(ms < HOUR ? clock : text === formatSpan(ms)).toBe(true)
    }),
    { numRuns: 500 },
  )
})

// The bound holds in zones that shift by at most an hour (all of CI's); a zone that once skipped
// a whole day, like Pacific/Apia in Dec 2011, would break it without an app bug.
test('nextAt is always ahead, and at most a day away, plus an hour when clocks change', () => {
  const timeOfDay = fc
    .tuple(fc.integer({ min: 0, max: 23 }), fc.integer({ min: 0, max: 59 }))
    .map(([h, m]) => `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`)
  fc.assert(
    fc.property(timeOfDay, anyMoment, (time, now) => {
      const next = nextAt(time, now)
      expect(next.getTime()).toBeGreaterThan(now.getTime())
      expect(next.getTime() - now.getTime()).toBeLessThanOrEqual(DAY + HOUR)
    }),
    { numRuns: 500 },
  )
})
