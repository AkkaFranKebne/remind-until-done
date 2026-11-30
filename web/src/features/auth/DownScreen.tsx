import { useMutation } from '@tanstack/react-query'
import { ServerOff } from 'lucide-react'
import { useEffect } from 'react'
import { CenteredScreen } from '../../components/ui/CenteredScreen'
import { MIN_BUSY_MS, StatusMessage } from '../../components/ui/StatusMessage'
import { TopBar } from '../../components/ui/TopBar'
import { useAuth } from './useAuth'

/**
 * How often to ask again while this shows. Not the offline screen's 15 s: a suspended database
 * may stay down for hours or until next month (design doc 4.2), so a slower pace is plenty.
 */
export const DOWN_RECHECK_MS = 60_000

/**
 * The API can't reach its database (503 down, decision 94), for example Neon's free plan suspended
 * at its monthly limit. The session is kept; sign-in goes on by itself once GET /me answers, which
 * touches the database (/healthz would answer while it's still down). It asks again every minute
 * while the app is on screen, and at once when it comes back on screen. No Sign out: that goes
 * through the API too. Design Inventory → Global screens → "Down for a bit".
 */
export function DownScreen() {
  const { retrySignIn } = useAuth() // stable (AuthProvider)
  const tap = useMutation({
    // Spins until GET /me has answered, and at least MIN_BUSY_MS.
    mutationFn: () =>
      Promise.all([
        retrySignIn(),
        new Promise((resolve) => window.setTimeout(resolve, MIN_BUSY_MS)),
      ]),
    networkMode: 'always',
  })

  useEffect(() => {
    const askIfShown = () => {
      if (document.visibilityState === 'visible') void retrySignIn()
    }
    const timer = window.setInterval(askIfShown, DOWN_RECHECK_MS)
    document.addEventListener('visibilitychange', askIfShown)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', askIfShown)
    }
  }, [retrySignIn])

  return (
    <CenteredScreen header={<TopBar showSettings={false} />}>
      <StatusMessage
        icon={ServerOff}
        title="rud. is down for a bit."
        body="It's us, not you. Your reminders are safe, but nags are paused until we're back."
        checking={tap.isPending}
        onTryAgain={() => tap.mutate()}
      />
    </CenteredScreen>
  )
}
