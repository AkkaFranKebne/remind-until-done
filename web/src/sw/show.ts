import type { ShownNotification } from './notification'

/** What this needs from the worker's registration (small, so tests can pass a fake tray). */
type Tray = {
  getNotifications: () => Promise<readonly Pick<Notification, 'tag' | 'close'>[]>
  showNotification: (title: string, options?: NotificationOptions) => Promise<void>
}

/**
 * The longest the tray may take to list its notifications. Notifications wait in a queue
 * (oneAtATime), so a listing that never answered would hold back every later nag.
 */
export const LIST_TIMEOUT_MS = 3000

/** Closes a reminder's notifications. Best effort: if they can't be listed in time, they stay. */
export async function closeAllOf(tray: Pick<Tray, 'getNotifications'>, tag: string) {
  let timer: ReturnType<typeof setTimeout> | undefined
  const tooSlow = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('listing took too long')), LIST_TIMEOUT_MS)
  })
  try {
    const shown = await Promise.race([tray.getNotifications(), tooSlow])
    for (const one of shown) if (one.tag === tag) one.close()
  } catch {
    // Can't list them here: the next nag or the app closes them.
  } finally {
    clearTimeout(timer)
  }
}

/**
 * Shows a push's notification, and only the newest one per reminder: its older nags are closed
 * first. Chrome already replaces a notification with the same tag, but iPhone Safari keeps them
 * all (WebKit bug 258922), so a night of missed nags left 12 copies there (design doc decision 59).
 * Closed before showing: once Safari "replaces" one, it drops it from getNotifications() while it
 * stays on screen, and nothing can close it any more. All are listed and filtered here, because
 * other apps found Safari's tag filter unreliable. Closing is best effort; the new one always
 * shows (iOS requires a notification per push).
 */
export async function showOnlyNewest(tray: Tray, { title, options }: ShownNotification) {
  const { tag } = options
  if (tag) await closeAllOf(tray, tag)
  await tray.showNotification(title, options)
}

/**
 * Runs jobs one after another, each after the last has finished, whether it worked or not. Two
 * nags for one reminder can arrive at once (a phone that held one back), and the browser runs
 * their push handlers side by side: the second listed the tray before the first had shown, found
 * nothing to close, and both stayed on an iPhone (decision 99). Queued, each nag finds the one
 * before it.
 */
export function oneAtATime() {
  let last: Promise<unknown> = Promise.resolve()
  return <T>(job: () => Promise<T>): Promise<T> => {
    const run = last.then(job, job)
    last = run.catch(() => undefined)
    return run
  }
}
