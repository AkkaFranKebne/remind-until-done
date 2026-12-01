import type { ReminderStatusKind } from '../../components/ui/status'
import type { Reminder } from '../../lib/api/generated/model'
import { formatCountdown, formatDoneAgo, formatSpan, formatStartsIn } from '../../lib/dates'
import { intervalOptions } from './addReminderForm'

/** Pushes per cycle before a reminder counts as overdue (the API's MaxPushes). */
export const MAX_PUSHES = 12

/**
 * How urgent a row looks: the row colour (Inventory → "Nag-count row tints").
 * waiting → nag-low (pushes 1–3) → nag-mid (4–8) → nag-high (9–11) → overdue (12, no Done) · done.
 */
export type RowLevel = 'waiting' | 'nag-low' | 'nag-mid' | 'nag-high' | 'overdue' | 'done'

export function rowLevel(r: Reminder): RowLevel {
  if (r.status === 'done') return 'done'
  if (r.nagsExhausted) return 'overdue'
  if (r.nagCount === 0) return 'waiting' // includes "sending" its first push
  if (r.nagCount <= 3) return 'nag-low'
  if (r.nagCount <= 8) return 'nag-mid'
  return 'nag-high'
}

/** The status category: tiles, the chip, the filter. */
export function statusKind(r: Reminder): ReminderStatusKind {
  const level = rowLevel(r)
  if (level === 'waiting' || level === 'overdue' || level === 'done') return level
  return 'nagging'
}

/** The row's second line (Inventory → UX Copy → row sub-lines). */
export function rowSubLine(r: Reminder, now: Date = new Date()): string {
  // No "(5/12)": the reminder page shows Times bothered (decision 63).
  switch (rowLevel(r)) {
    case 'waiting':
      return formatStartsIn(new Date(r.dueAt), now)
    case 'nag-low':
      return 'Gently nagging'
    case 'nag-mid':
      return 'Still here'
    case 'nag-high':
      return 'Getting desperate'
    case 'overdue':
      return "We gave up. You didn't."
    case 'done':
      return r.doneAt ? formatDoneAgo(new Date(r.doneAt), now) : 'Done'
  }
}

/**
 * The reminder page's funny line, in the middle of the page (Inventory → UX Copy, owner
 * decisions 2026-10-15, 2026-10-26 and 2026-12-01). Nagging shows the latest push's line, done the line picked
 * when it was marked done (design doc 3.8). A reminder without one, like one that started nagging
 * before the API saved lines, shows the fixed text.
 */
export function pageSubLine(r: Reminder): string {
  switch (rowLevel(r)) {
    case 'waiting':
      return 'Waiting patiently to nag you soon.'
    case 'overdue':
      return "We gave it everything we had. 12 reminders. Zero response. You're on your own now."
    case 'done':
      return r.line ?? 'Done. We knew you had it in you.'
    default:
      return r.line ?? rowSubLine(r)
  }
}

/**
 * The big countdown on the reminder page: its small label, the big value, and whether a push is
 * due right now (the value pulses until it arrives; Inventory → Motion "Countdown pulse").
 */
export type Countdown = { label: string; value: string; due: boolean }

/**
 * Waiting: time to the first push ("Starting now" in its last minute). Nagging: time to the next
 * push, to the second (the API's nextNagAt). Overdue: how late, counted from the due time.
 * Done: no countdown (null).
 */
export function pageCountdown(r: Reminder, now: Date): Countdown | null {
  const due = new Date(r.dueAt).getTime()
  switch (rowLevel(r)) {
    case 'done':
      return null
    case 'waiting':
      return due - now.getTime() < 60_000
        ? { label: 'First nag', value: 'Starting now', due: true }
        : { label: 'Starts in', value: formatSpan(due - now.getTime()), due: false }
    case 'overdue':
      return { label: 'Overdue by', value: formatSpan(now.getTime() - due), due: false }
    default: {
      // While a push is going out there's no next time yet: 00:00.
      const next = r.nextNagAt ? new Date(r.nextNagAt).getTime() : now.getTime()
      const value = formatCountdown(next - now.getTime())
      return { label: 'Next nag in', value, due: value === formatCountdown(0) }
    }
  }
}

/** "1 h", "5 min": the chip's label, or minutes for a value without a chip. */
export function intervalLabel(minutes: number): string {
  return intervalOptions.find((o) => o.value === String(minutes))?.label ?? `${minutes} min`
}

/**
 * When the countdown has just reached 0 (the first or next push is due), the server is about to
 * change the reminder: ask again every 15 s for 5 minutes, so the page moves on by itself.
 * Not while waiting for nothing: done and overdue reminders have no countdown to reach.
 */
export function pollAfterCountdown(r: Reminder, now = Date.now()): number | false {
  const level = rowLevel(r)
  if (level === 'done' || level === 'overdue') return false
  const at = Date.parse(level === 'waiting' ? r.dueAt : (r.nextNagAt ?? r.updatedAt))
  return now >= at && now - at < 5 * 60_000 ? 15_000 : false
}

const GROUP: Record<RowLevel, number> = {
  overdue: 0,
  'nag-high': 1,
  'nag-mid': 1,
  'nag-low': 1,
  waiting: 2,
  done: 3,
}
// Earlier first; a missing time last.
const byTime = (a: string | null | undefined, b: string | null | undefined) =>
  a && b ? Date.parse(a) - Date.parse(b) : Number(!a) - Number(!b)

/**
 * The order of the active list (owner decision 2026-10-27, decision 64): overdue first, the
 * longest overdue first; then nagging, the most pushes sent first and, for the same count, the
 * soonest next nag (one sending its next push, with no next time yet, goes after); then waiting,
 * the soonest first push first. For `Array.sort`.
 */
export function listOrder(a: Reminder, b: Reminder): number {
  const byGroup = GROUP[rowLevel(a)] - GROUP[rowLevel(b)]
  if (byGroup !== 0) return byGroup
  if (statusKind(a) === 'nagging') {
    return b.nagCount - a.nagCount || byTime(a.nextNagAt, b.nextNagAt)
  }
  return byTime(a.dueAt, b.dueAt)
}
