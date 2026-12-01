import { toNotification } from './notification'
import { LIST_TIMEOUT_MS, oneAtATime, showOnlyNewest } from './show'

/** A notification tray like the browser's: shown notifications by tag, and what happened. */
function fakeTray({ listing = true, slowShow = false } = {}) {
  const log: string[] = []
  const shown: { tag: string; title: string }[] = []
  const tray = {
    getNotifications: () => {
      if (!listing) return Promise.reject(new Error('not supported'))
      return Promise.resolve(
        shown.map((n) => ({
          tag: n.tag,
          close: () => {
            shown.splice(shown.indexOf(n), 1)
            log.push(`close ${n.title}`)
          },
        })),
      )
    },
    showNotification: async (title: string, options?: NotificationOptions) => {
      // A real tray lists a notification only once it's on screen, a moment later.
      if (slowShow) await new Promise((resolve) => setTimeout(resolve, 0))
      // Like iPhone Safari: a new one with the same tag doesn't replace the old one.
      shown.push({ tag: options?.tag ?? '', title })
      log.push(`show ${title}`)
    },
  }
  return { tray, shown, log }
}

const nag = (reminderId: string, title: string) =>
  toNotification({ data: { reminderId, title, body: 'Still waiting for you.' } })

test('a new nag closes the reminder’s older ones first, so the tray keeps only the newest', async () => {
  const { tray, shown, log } = fakeTray()
  await showOnlyNewest(tray, nag('a', 'Pay rent 1'))
  await showOnlyNewest(tray, nag('b', 'Call mum'))
  await showOnlyNewest(tray, nag('a', 'Pay rent 2'))
  await showOnlyNewest(tray, nag('a', 'Pay rent 3'))

  expect(shown.map((n) => n.title)).toEqual(['Call mum', 'Pay rent 3'])
  // Closed before showing, or the new one would close itself.
  expect(log.slice(-2)).toEqual(['close Pay rent 2', 'show Pay rent 3'])
})

test('still shows the nag where notifications can’t be listed', async () => {
  const { tray, shown } = fakeTray({ listing: false })
  await showOnlyNewest(tray, nag('a', 'Pay rent'))
  expect(shown.map((n) => n.title)).toEqual(['Pay rent'])
})

test('a push that isn’t a reminder’s closes nothing', async () => {
  const { tray, shown } = fakeTray()
  const consolePush = toNotification({ notification: { title: 'Test', body: 'Hi' } })
  await showOnlyNewest(tray, consolePush)
  await showOnlyNewest(tray, consolePush)
  expect(shown).toHaveLength(2)
})

test('the bug, shown on the fake tray: two nags side by side both stay, since neither sees the other', async () => {
  const { tray, shown } = fakeTray({ slowShow: true })
  await Promise.all([
    showOnlyNewest(tray, nag('a', 'Pay rent 4')),
    showOnlyNewest(tray, nag('a', 'Pay rent 5')),
  ])
  expect(shown).toHaveLength(2)
})

test('two nags arriving at once, queued: only the newest stays (decision 99)', async () => {
  const { tray, shown } = fakeTray({ slowShow: true })
  const inTurn = oneAtATime()
  await Promise.all([
    inTurn(() => showOnlyNewest(tray, nag('a', 'Pay rent 4'))),
    inTurn(() => showOnlyNewest(tray, nag('a', 'Pay rent 5'))),
  ])
  expect(shown.map((n) => n.title)).toEqual(['Pay rent 5'])
})

test('a failed job doesn’t stop the queue, and its caller still hears about it', async () => {
  const inTurn = oneAtATime()
  const failed = inTurn(() => Promise.reject(new Error('no tray')))
  const next = inTurn(() => Promise.resolve('shown'))
  await expect(failed).rejects.toThrow('no tray')
  await expect(next).resolves.toBe('shown')
})

test('a tray that never lists still shows the nag, after the time limit, so the queue moves on', async () => {
  jest.useFakeTimers()
  try {
    const shown: string[] = []
    const stuckTray = {
      getNotifications: () => new Promise<never>(() => {}),
      showNotification: (title: string) => {
        shown.push(title)
        return Promise.resolve()
      },
    }
    const done = showOnlyNewest(stuckTray, nag('a', 'Pay rent'))
    await jest.advanceTimersByTimeAsync(LIST_TIMEOUT_MS)
    await done
    expect(shown).toEqual(['Pay rent'])
  } finally {
    jest.useRealTimers()
  }
})
