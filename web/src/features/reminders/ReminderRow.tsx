import { Link, useSearch } from '@tanstack/react-router'
import { cva } from 'class-variance-authority'
import { ArrowUpRight, Sparkle } from 'lucide-react'
import { StatusChip } from '../../components/ui/StatusChip'
import type { Reminder } from '../../lib/api/generated/model'
import { cn } from '../../lib/cn'
import { rowLevel, rowSubLine, statusKind, type RowLevel } from './reminderState'
import { fromList } from './useListSearch'

const row = cva(
  [
    // relative + z-10 on focus: the next card overlaps by 8px and would cover the focus ring.
    // shadow-row: the 1px frame in the row's own text colour (--row-frame), flat.
    'relative flex min-h-18 items-center gap-2.5 rounded-md px-3 shadow-row',
    'transition-colors duration-(--duration-fast) motion-reduce:transition-none',
    'focus-visible:z-10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-on-grad',
  ],
  {
    variants: {
      // The tint and text carry the urgency. Dark mode: dark tints of the same hue, light text
      // (index.css). Overdue also gets a thin ember ring, in both themes.
      level: {
        waiting: 'bg-waiting-row-bg text-on-grad',
        'nag-low': 'bg-nag-low text-nag-low-fg',
        'nag-mid': 'bg-nag-mid text-nag-mid-fg',
        'nag-high': 'bg-nag-high text-nag-high-fg',
        overdue: 'bg-tag-overdue text-tag-overdue-fg inset-ring inset-ring-row-overdue-ring',
        done: 'bg-tag-done text-tag-done-fg',
      } satisfies Record<RowLevel, string>,
      // Inventory → Motion 3e "Done list hello": the row hops once, at its place in the stagger (`stagger`).
      hello: { true: 'animate-done-hop motion-reduce:animate-none', false: '' },
    },
  },
)

/**
 * One reminder in the list, as the Inventory's phone mockup: the background and text colour
 * carry the urgency (waiting mauve → gold → amber → orange → overdue ember; done green),
 * a status chip on every row, from the 4th push a pulsing dot. The whole row is a link to /r/:id.
 * Design Inventory → Phone Screens → "/ — Reminders list", Components → "ReminderRow",
 * Motion 3 "Nag pulse dot", Motion 3e "Done list hello".
 */
export function ReminderRow({
  reminder,
  now,
  className,
  hop,
  sparkle = false,
}: {
  reminder: Reminder
  now?: Date
  className?: string
  /** Done list hello: this row hops, as row number `hop` (0 = first) of the stagger. */
  hop?: number
  /** Done list hello: sparkles pop on this row, the reminder just done. */
  sparkle?: boolean
}) {
  const level = rowLevel(reminder)
  const kind = statusKind(reminder)
  const pulse = level === 'nag-mid' || level === 'nag-high'
  // The picked tile goes along, so the reminder page's Back returns to it (useListSearch).
  const { show } = useSearch({ strict: false })

  return (
    <Link
      to="/r/$id"
      params={{ id: reminder.id }}
      state={fromList(show)}
      className={cn(row({ level, hello: hop !== undefined }), className)}
      style={hop !== undefined ? stagger(hop) : undefined}
    >
      {sparkle ? <Sparkles /> : null}
      <span className="min-w-0 flex-1 py-3">
        <span
          className={cn(
            'block truncate text-base font-semibold',
            level === 'done' && 'line-through decoration-tag-done-fg/40',
          )}
        >
          {reminder.title}
        </span>
        {/* 90%: the mockup's 75% is below 4.5:1 for small text. tokens.contrast.test.ts checks
            the sub-line at this opacity on every row colour. */}
        <span className="mt-0.5 flex items-center gap-1.5 text-xs opacity-90">
          {rowSubLine(reminder, now)}
          {pulse ? (
            <span
              aria-hidden="true"
              className="size-2 shrink-0 rounded-full bg-current animate-nag-pulse motion-reduce:animate-none"
            />
          ) : null}
        </span>
      </span>
      <span className="flex shrink-0 flex-col items-end justify-center gap-1 py-3">
        <StatusChip size="sm" status={kind} onRow onNagHigh={level === 'nag-high'} />
        <ArrowUpRight aria-hidden="true" size={16} strokeWidth={2.5} />
      </span>
    </Link>
  )
}

/** The place in a stagger, read by the animate-done-hop and animate-sparkle delays (index.css). */
const stagger = (i: number) => ({ '--i': i })

declare module 'react' {
  interface CSSProperties {
    /** A place in a stagger (Inventory → Motion 3e "Done list hello"): see `stagger`. */
    '--i'?: number
  }
}

/** Where the three sparkles sit on the row, and their sizes (Inventory → Motion 3e "Done list hello"), in the order they pop. */
const SPARKLES = [
  { at: 'left-2 top-1', size: 14 },
  { at: 'left-1/2 top-2', size: 10 },
  { at: 'right-16 bottom-2', size: 12 },
]

/**
 * Three small sparkles in the row's own text colour, popping one after another, then gone. Only
 * decoration: hidden from screen readers and from taps. Reduced motion: not drawn.
 */
function Sparkles() {
  return SPARKLES.map(({ at, size }, i) => (
    <Sparkle
      key={at}
      aria-hidden="true"
      size={size}
      strokeWidth={1.5}
      fill="currentColor"
      style={stagger(i)}
      className={cn('pointer-events-none absolute animate-sparkle motion-reduce:hidden', at)}
    />
  ))
}
