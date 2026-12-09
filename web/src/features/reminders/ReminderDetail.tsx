import { useNavigate } from '@tanstack/react-router'
import { cva } from 'class-variance-authority'
import { Check, ChevronLeft, Pencil, Trash2 } from 'lucide-react'
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { AppScreen } from '../../app/AppScreen'
import { Button } from '../../components/ui/Button'
import { ConfirmSheet } from '../../components/ui/ConfirmSheet'
import { IconButton, IconLink } from '../../components/ui/IconButton'
import { useToast } from '../../components/ui/useToast'
import type { Reminder } from '../../lib/api/generated/model'
import { useDeleteReminder, useMarkReminderDone } from '../../lib/api/generated/reminders/reminders'
import { cn } from '../../lib/cn'
import { formatTook } from '../../lib/dates'
import { useNow } from '../../lib/useNow'
import { sayDoneHello } from './doneHello'
import { EditReminderSheet } from './EditReminderSheet'
import {
  intervalLabel,
  MAX_PUSHES,
  pageCountdown,
  pageSubLine,
  rowLevel,
  type RowLevel,
} from './reminderState'
import { toastText } from './toastText'
import { useListSearch } from './useListSearch'
import { useReminderChanged } from './useReminderChanged'
import { ERROR, errorText } from '../../lib/api/errorText'

/** Each state's gradient (index.css: strong top in light, dark tint in dark). */
const background = {
  waiting: 'bg-(image:--grad-detail-waiting)',
  'nag-low': 'bg-(image:--grad-detail-nag-low)',
  'nag-mid': 'bg-(image:--grad-detail-nag-mid)',
  'nag-high': 'bg-(image:--grad-detail-nag-high)',
  overdue: 'bg-(image:--grad-detail-overdue)',
  done: 'bg-(image:--grad-detail-done)',
} satisfies Record<RowLevel, string>

/** One text colour per state: title, line, countdown, icons (the TopBar tone uses the same). */
const stateText = {
  waiting: 'text-on-grad',
  'nag-low': 'text-nag-low-fg',
  'nag-mid': 'text-nag-mid-fg',
  'nag-high': 'text-nag-high-fg',
  overdue: 'text-tile-overdue-fg',
  done: 'text-tag-done-fg',
} satisfies Record<RowLevel, string>

/** How long the done state shows after tapping Done, before the page leaves (decision 73). */
const DONE_PAUSE_MS = 2000

const label = 'text-xs font-semibold tracking-wider text-on-grad-fg2 uppercase'

/**
 * The funny line in the middle, between the stats and the button: big, and it comes in when the page opens. From
 * push 4 (and overdue) it also wiggles a few times, to draw the eye (Inventory → Motion "Funny
 * line"). Reduced motion: it just shows.
 */
const funnyLine = cva('text-center text-title font-bold text-balance motion-reduce:animate-none', {
  variants: {
    level: {
      waiting: 'animate-line-in',
      'nag-low': 'animate-line-in',
      'nag-mid': 'animate-line-in-nudge',
      'nag-high': 'animate-line-in-nudge',
      overdue: 'animate-line-in-nudge',
      done: 'animate-line-in',
    } satisfies Record<RowLevel, string>,
  },
})

/**
 * The big countdown. While a push is due ("Starting now", 00:00) it pulses until the push
 * arrives and the page moves on (Inventory → Motion "Countdown pulse"); reduced motion: still.
 */
const countdownValue = cva('text-countdown font-bold tracking-wide tabular-nums', {
  variants: {
    pulse: { true: 'animate-count-pulse motion-reduce:animate-none', false: '' },
  },
})

/**
 * The reminder page (/r/:id) for a loaded reminder: its title and note on the state's gradient,
 * a countdown, how often it nags, the funny line, and the actions: Done (the main one; once done,
 * a Delete button instead), edit ("Adjust the trap"), delete (asks first). No "Remind later"
 * here, and none on the notification either (decision 98).
 * Design Inventory → Phone Screens → "ReminderPage /r/:id" (mockup approved 2026-10-15).
 */
export function ReminderDetail({
  reminder,
  defaultTimeOfDay,
}: {
  reminder: Reminder
  /** The user's morning time, for the edit sheet's "Tomorrow" chip. */
  defaultTimeOfDay: string
}) {
  const navigate = useNavigate()
  const listSearch = useListSearch()
  const changed = useReminderChanged()
  const toast = useToast()
  const level = rowLevel(reminder)
  const done = level === 'done'
  // Nagging counts down to the second; the other states change by the minute.
  const now = useNow(level.startsWith('nag-') ? 1000 : 60_000)
  const [editing, setEditing] = useState(false)
  const [askDelete, setAskDelete] = useState(false)
  // When the Done tapped here happened: it can't go stale, since a later Done has its own time.
  const [tappedDoneAt, setTappedDoneAt] = useState<string | null>(null)
  // The state the page had when Done was tapped: its gradient stays under the done wash while
  // the wash grows, even once the server has said done (Inventory → Motion 3f).
  const [washFrom, setWashFrom] = useState<RowLevel | null>(null)

  const markDone = useMarkReminderDone({
    mutation: {
      onSuccess: (updated) => {
        setTappedDoneAt(updated.doneAt ?? null)
        return changed(reminder.id, updated)
      },
    },
  })

  // Done tapped here and the server said yes (and nothing changed it since, like an edit).
  const justDone = tappedDoneAt !== null && reminder.doneAt === tappedDoneAt
  // The page looks done from the tap on, before the server says so: the done gradient grows
  // from the button, the colours fade, the button turns into "Done" (Inventory → Motion 3f "Done
  // turns the page green"). If the server says no, it all goes back.
  const washOn = markDone.isPending || justDone
  const look: RowLevel = washOn ? 'done' : level

  // To the Done list, sliding off to the right over it (decision 73; the slide is in index.css).
  // Once: the timer and a tap on "Done" can't both send the page.
  const left = useRef(false)
  const leave = useCallback(() => {
    if (left.current) return
    left.current = true
    // The list says hello once it's there: rows hop, this one sparkles (Inventory → Motion 3e "Done list hello").
    sayDoneHello(reminder.id)
    void navigate({ to: '/', search: { show: 'done' }, viewTransition: true })
  }, [navigate, reminder.id])

  // After Done here: a moment on the done state, then the page leaves. Only after a tap: a done
  // reminder opened later stays open. An open sheet holds the page: the user is doing something.
  const leaveSoon = justDone && !editing && !askDelete
  useEffect(() => {
    if (!leaveSoon) return
    const timer = window.setTimeout(leave, DONE_PAUSE_MS)
    return () => window.clearTimeout(timer)
  }, [leaveSoon, leave])

  const remove = useDeleteReminder({
    mutation: {
      onSuccess: async () => {
        // Same as a swipe-delete on the list: back there (the same tile), with the toast.
        toast.success(toastText.deleted)
        await navigate({ to: '/', search: listSearch })
        await changed(reminder.id)
      },
      onError: () => setAskDelete(false),
    },
  })
  const failed = markDone.isError || remove.isError

  const countdown = pageCountdown(reminder, now)
  const line = pageSubLine(reminder)
  const count = (
    <>
      {reminder.nagCount}{' '}
      <span className="text-sm font-normal text-on-grad-fg2">/ {MAX_PUSHES}</span>
    </>
  )
  const stats: { term: string; value: ReactNode }[] = done
    ? [
        { term: 'Nagged', value: count },
        {
          term: 'Took',
          value: formatTook(
            Date.parse(reminder.doneAt ?? reminder.updatedAt) - Date.parse(reminder.dueAt),
          ),
        },
      ]
    : [
        { term: 'Nagging every', value: intervalLabel(reminder.nagIntervalMin) },
        { term: 'Times bothered', value: count },
      ]

  return (
    <AppScreen
      tone={look}
      // Under the wash, the gradient the page had at the tap (see washFrom).
      background={background[washOn && washFrom ? washFrom : level]}
      // On an active reminder the layer is there from the start, off: a transition needs a
      // before, so a layer added already on would just show, not grow. A done reminder opened
      // later has none.
      under={
        !done || washFrom ? (
          <div
            aria-hidden="true"
            data-testid="done-wash"
            data-on={washOn || undefined}
            className="done-wash pointer-events-none absolute inset-0 -z-10 bg-(image:--grad-detail-done)"
          />
        ) : null
      }
      tight
    >
      {/* state-fade: the text colour (and what takes it, icons and lines) fades with the wash. */}
      <div className={cn('state-fade flex flex-1 flex-col', stateText[look])}>
        {/* Back lines up with the title; Edit and Delete end where the TopBar's Settings
            icon ends, so the right-hand icons sit in one column. */}
        <div className="-mr-1.5 -ml-3.5 flex items-center">
          <IconLink
            to="/"
            search={listSearch}
            icon={ChevronLeft}
            size="sm"
            label="Back"
            className="text-current"
          />
          <span className="flex-1" />
          <IconButton
            icon={Pencil}
            label="Edit"
            className="text-current"
            onClick={() => setEditing(true)}
          />
          <IconButton
            icon={Trash2}
            label="Delete"
            className="text-current"
            onClick={() => setAskDelete(true)}
          />
        </div>

        <h1
          className={cn(
            'mt-2 text-title font-bold text-balance break-words',
            done && 'line-through decoration-current/40',
          )}
        >
          {reminder.title}
        </h1>
        {reminder.note ? (
          // The note, as typed (line breaks kept), in the title's colour: the line under the
          // title used to be the funny line, which now sits in the middle (2026-12-01).
          <p className="mt-1.5 text-base break-words whitespace-pre-line">{reminder.note}</p>
        ) : null}

        <div className="mt-6 flex flex-col items-center gap-2 border-b border-current/20 pb-4">
          <p className={label}>{countdown ? countdown.label : 'Completed'}</p>
          {done ? (
            <Check aria-hidden="true" size={48} strokeWidth={1.75} />
          ) : countdown ? (
            <p className={countdownValue({ pulse: countdown.due })}>{countdown.value}</p>
          ) : null}
        </div>

        <dl className="grid grid-cols-2 py-3">
          {stats.map(({ term, value }, i) => (
            <div
              key={term}
              className={cn(
                'flex flex-col gap-1 pr-3',
                i === 0 ? 'border-r border-current/20' : 'pl-4',
              )}
            >
              <dt className={label}>{term}</dt>
              <dd className="text-xl font-bold text-fg">{value}</dd>
            </div>
          ))}
        </dl>

        {/* The funny line in the middle of the free space, a size up from the stats (owner,
            2026-12-01: it was at the bottom, above the button, in text-xl). */}
        <div className="flex flex-1 items-center justify-center py-6">
          {/* key: a new line (M5: one per push) plays the entrance again. */}
          <p key={line} className={funnyLine({ level })}>
            {done ? (
              <Check
                aria-hidden="true"
                size={24}
                strokeWidth={2.5}
                className="mr-2 inline align-middle"
              />
            ) : null}
            {line}
          </p>
        </div>

        <div className="flex flex-col gap-2">
          {failed ? (
            <p role="alert" className="text-sm text-error-text">
              {errorText(markDone.error ?? remove.error, ERROR.generic)}
            </p>
          ) : null}
          {done && !washOn ? (
            // A done reminder stays done (editing its time makes it active again), so its one
            // action is Delete: the same confirm sheet as the trash icon. A calm card-coloured
            // button, not red: red is for the final "Delete" in the sheet (2026-10-26).
            <Button size="lg" variant="surface" icon={Trash2} onClick={() => setAskDelete(true)}>
              Delete
            </Button>
          ) : washOn ? (
            // Right after the tap, until the page leaves: a green "Done" (Inventory → Motion 3f),
            // not Delete. Once the server said yes, a tap goes to the Done list at once, the same
            // way as after the pause; before that it waits for the server.
            <Button
              size="lg"
              variant="done"
              colourFade
              icon={Check}
              // Before the server's answer a tap waits: say so to screen readers.
              aria-busy={markDone.isPending || undefined}
              aria-label={justDone ? 'Done, open the Done list' : undefined}
              onClick={() => {
                if (justDone) leave()
              }}
            >
              Done
            </Button>
          ) : (
            <Button
              size="lg"
              colourFade
              icon={Check}
              onClick={() => {
                remove.reset() // the message below is about the newest try
                setWashFrom(level)
                markDone.mutate({ id: reminder.id })
              }}
            >
              Mark as done
            </Button>
          )}
        </div>
      </div>

      <EditReminderSheet
        reminder={reminder}
        open={editing}
        onOpenChange={setEditing}
        defaultTimeOfDay={defaultTimeOfDay}
      />
      <ConfirmSheet
        open={askDelete}
        onOpenChange={setAskDelete}
        icon={Trash2}
        title="Delete this reminder?"
        confirmLabel="Delete"
        cancelLabel="Keep it"
        danger
        confirming={remove.isPending}
        onConfirm={() => {
          markDone.reset()
          remove.mutate({ id: reminder.id })
        }}
      >
        We&apos;ll stop nagging. Just this once.
      </ConfirmSheet>
    </AppScreen>
  )
}
