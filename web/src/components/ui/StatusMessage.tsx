import { RefreshCw, type LucideIcon } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { Button } from './Button'

/**
 * The least time Try again spins. In flight mode Android fails the check at once, so the spinner
 * only blinked and the tap looked like it did nothing.
 */
export const MIN_BUSY_MS = 1000

/**
 * A full-page message in place of a page's content, with Try again: an icon in a tile, a heading
 * that takes focus, a line, and the button. The offline message and "rud. is down for a bit" use
 * it, so the two can't drift apart (Design Inventory → Phone Screens → "Offline — no cache",
 * Global screens → "Down for a bit").
 */
export function StatusMessage({
  icon: Icon,
  title,
  body,
  checking = false,
  onTryAgain,
}: {
  icon: LucideIcon
  title: string
  body: string
  /** The user tapped Try again and we're waiting for the answer. */
  checking?: boolean
  onTryAgain: () => void
}) {
  const heading = useRef<HTMLHeadingElement>(null)
  // Read while rendering: once the page below is hidden, the browser drops its focus.
  const before = useRef(document.activeElement)
  // The same for the scroll position: the hidden page has no height.
  const scrolled = useRef(window.scrollY)

  // Move focus here, so a screen reader says what happened, and put it and the scroll position back
  // afterwards. Not out of an open sheet: that stays usable over this message.
  useEffect(() => {
    const previous = before.current
    const top = scrolled.current
    const inSheet = previous?.closest('[role="dialog"], [role="alertdialog"]')
    if (!inSheet) heading.current?.focus()
    return () => {
      if (!inSheet && previous instanceof HTMLElement && previous.isConnected) {
        previous.focus({ preventScroll: true })
      }
      window.scrollTo(0, top)
    }
  }, [])

  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3.5 px-3 text-center">
      <span
        aria-hidden="true"
        className="flex size-14 items-center justify-center rounded-md bg-bg3 text-fg3"
      >
        <Icon size={24} strokeWidth={1.75} />
      </span>
      <h1 ref={heading} tabIndex={-1} className="text-lg font-bold text-balance outline-none">
        {title}
      </h1>
      <p className="text-sm text-balance text-fg2">{body}</p>
      <Button
        variant="ghost"
        size="lg"
        icon={RefreshCw}
        className="mt-2 w-full max-w-sm"
        loading={checking}
        onClick={onTryAgain}
      >
        Try again
      </Button>
    </div>
  )
}
