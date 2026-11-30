import { onlineManager, useMutation } from '@tanstack/react-query'
import { WifiOff } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { serverReachable } from '../../lib/online'
import { MIN_BUSY_MS, StatusMessage } from './StatusMessage'

/** While this shows, how often to look for the connection coming back. */
const RECHECK_MS = 15_000

/** The message itself. Design Inventory → Phone Screens → "Offline — no cache". */
export function OfflineMessage({
  checking = false,
  onTryAgain,
}: {
  /** The user tapped Try again and we're waiting for the answer. */
  checking?: boolean
  onTryAgain: () => void
}) {
  return (
    <StatusMessage
      icon={WifiOff}
      title="You're completely offline."
      body="No connection, no cache, no rud. Even we can't nag you without the internet."
      checking={checking}
      onTryAgain={onTryAgain}
    />
  )
}

/**
 * The offline message in place of a page's content (design doc 5.3). It goes away by itself: when
 * the browser says we're back, or when the server answers one of the checks here. navigator.onLine
 * can be wrong in both directions, so the browser alone isn't enough. The checks run quietly; only
 * a tap on Try again shows as busy. networkMode 'always': the one job that must run while offline.
 */
export function OfflineContent({ onBack }: { onBack?: () => void }) {
  // Kept in a ref so the checks always call the newest one, without restarting the timer.
  const back = useRef(onBack)
  useEffect(() => {
    back.current = onBack
  }, [onBack])
  const check = useRef(async () => {
    if (!(await serverReachable())) return
    onlineManager.setOnline(true)
    back.current?.()
  })
  const tap = useMutation({
    mutationFn: () =>
      Promise.all([
        check.current(),
        new Promise((resolve) => window.setTimeout(resolve, MIN_BUSY_MS)),
      ]),
    networkMode: 'always',
  })

  useEffect(() => {
    void check.current() // at once: one failed request may have been a blip
    const timer = window.setInterval(() => void check.current(), RECHECK_MS)
    const stop = onlineManager.subscribe((online) => {
      if (online) back.current?.()
    })
    return () => {
      window.clearInterval(timer)
      stop()
    }
  }, [])

  return <OfflineMessage checking={tap.isPending} onTryAgain={() => tap.mutate()} />
}
