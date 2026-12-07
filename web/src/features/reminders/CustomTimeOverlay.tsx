import { Input } from '@base-ui/react/input'
import { useRef, type FocusEvent, type Ref } from 'react'
import { toLocalInputValue } from '../../lib/dates'
import { showPickerOf } from '../../lib/showPicker'
import { isAndroid } from '../pwa/platform'

const OVERLAY = 'absolute inset-0 size-full cursor-pointer opacity-0 text-input'

/**
 * The invisible native picker over the "Custom…" chip (Inventory → TimeChips). `value` and what
 * `onPick` gets are datetime-local values, "2026-12-08T09:00", in the phone's zone.
 *
 * Android (decision 104): Chrome draws a combined date-time field as wheels, with no month view.
 * So there the chip opens a date field, which Chrome draws as a month calendar, and once a day is
 * picked a hidden time field opens Android's clock, like native apps do. The day is kept at once
 * with a time (the earlier pick's, or the default time, or the next full hour if that has passed
 * today), so cancelling the clock still leaves a valid pick. iPhone Safari and computers keep the
 * combined field: their pickers already show a calendar.
 */
export function CustomTimeOverlay({
  inputRef,
  value,
  now,
  fallbackTime,
  onPick,
  onLeave,
}: {
  /** The input a tap or Space opens (openPicker in ReminderFormSheet). */
  inputRef: Ref<HTMLInputElement>
  value: string
  now: Date
  /** "HH:MM": the time a picked day gets until the clock sets one (the user's default time). */
  fallbackTime: string
  onPick: (value: string) => void
  /** Focus left the picker for nowhere: put it back on the chips. */
  onLeave: () => void
}) {
  const timeRef = useRef<HTMLInputElement>(null)
  const nowValue = toLocalInputValue(now)
  const blur = (e: FocusEvent<HTMLInputElement>) => {
    // Only when focus goes nowhere: a tap on another field keeps it there.
    if (!e.relatedTarget) onLeave()
  }

  if (!isAndroid(navigator.userAgent)) {
    return (
      <Input
        ref={inputRef}
        type="datetime-local"
        aria-label="Custom date and time"
        tabIndex={-1}
        min={nowValue}
        value={value}
        onChange={(e) => {
          if (e.currentTarget.value !== '') onPick(e.currentTarget.value)
        }}
        onClick={(e) => showPickerOf(e.currentTarget)}
        onBlur={blur}
        className={OVERLAY}
      />
    )
  }

  const today = nowValue.slice(0, 10)
  const day = value.slice(0, 10)

  /** The time a newly picked day starts with: never already past. */
  function startTime(date: string) {
    const time = value.slice(11, 16) || fallbackTime
    if (date !== today || time > nowValue.slice(11, 16)) return time
    // After 23:00 there is no next full hour today: 23:00 has passed, but the clock opens on it to
    // fix, and if it can't open, the form's "already passed" check catches it on save.
    const nextHour = Math.min(now.getHours() + 1, 23)
    return `${String(nextHour).padStart(2, '0')}:00`
  }

  function pickDay(date: string) {
    if (date === '') return // the calendar's Clear: keep the previous pick
    const time = startTime(date)
    onPick(`${date}T${time}`)
    const clock = timeRef.current
    if (!clock) return
    clock.value = time
    try {
      clock.showPicker() // allowed only right after a tap: if Chrome refuses, the day stays picked
    } catch {
      // no clock: the chip shows the day with startTime, and a new tap can change it
    }
  }

  return (
    <>
      <Input
        ref={inputRef}
        type="date"
        aria-label="Custom date"
        tabIndex={-1}
        min={today}
        value={day}
        onChange={(e) => pickDay(e.currentTarget.value)}
        onClick={(e) => showPickerOf(e.currentTarget)}
        onBlur={blur}
        className={OVERLAY}
      />
      <Input
        ref={timeRef}
        type="time"
        aria-label="Custom time"
        tabIndex={-1}
        // Shows the current pick's time when a screen reader user opens it directly.
        value={value.slice(11, 16)}
        onChange={(e) => {
          const time = e.currentTarget.value
          if (time !== '' && day !== '') onPick(`${day}T${time}`)
        }}
        className="sr-only"
      />
    </>
  )
}
