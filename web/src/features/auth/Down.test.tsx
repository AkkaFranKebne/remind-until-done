import { act, fireEvent, screen } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { server } from '../../mocks/server'
import { FakeAuthClient, tester } from '../../test-utils/fakeAuthClient'
import { renderApp } from '../../test-utils/renderApp'
import { mockReminders } from '../../test-utils/reminders'
import { DOWN_RECHECK_MS } from './DownScreen'

const DOWN = { name: 'rud. is down for a bit.' }

const meBody = {
  id: 'u1',
  email: 'tester@example.com',
  timezone: 'Europe/Stockholm',
  defaultTimeOfDay: '09:00',
  defaultNagIntervalMin: 60,
  personalisedLines: true,
}

const downAnswer = () =>
  HttpResponse.json(
    { error: { code: 'down', message: 'rud. is down for a bit, try again later' } },
    { status: 503 },
  )

/** GET /me answers 503 down until up() is called. */
function databaseDown() {
  let up = false
  server.use(http.get('*/api/v1/me', () => (up ? HttpResponse.json(meBody) : downAnswer())))
  return () => {
    up = true
  }
}

describe('opening the app while rud. is down (its database, decision 94)', () => {
  beforeEach(() => mockReminders({}))

  it('keeps the session and the page, says so, and goes on after Try again', async () => {
    const up = databaseDown()
    const client = new FakeAuthClient(tester)
    const router = renderApp('/settings', client)

    expect(await screen.findByRole('heading', DOWN)).toHaveFocus()
    expect(
      screen.getByText(
        "It's us, not you. Your reminders are safe, but nags are paused until we're back.",
      ),
    ).toBeInTheDocument()
    expect(client.signOutCalls).toBe(0) // not the old "Sign-in failed", which signed out
    expect(router.state.location.pathname).toBe('/settings')
    expect(screen.queryByRole('link', { name: /settings/i })).toBeNull() // no Settings, no Sign out

    up()
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))

    expect(await screen.findByRole('heading', { name: 'Settings' })).toBeInTheDocument()
  })

  it('on /login too: the down message, not the login page with an error', async () => {
    databaseDown()
    const client = new FakeAuthClient(tester)
    renderApp('/login', client)

    expect(await screen.findByRole('heading', DOWN)).toBeInTheDocument()
    expect(client.signOutCalls).toBe(0)
  })

  it('asks again by itself every minute while the app is on screen', async () => {
    let up = false
    let asked = 0
    server.use(
      http.get('*/api/v1/me', () => {
        asked += 1
        return up ? HttpResponse.json(meBody) : downAnswer()
      }),
    )
    jest.useFakeTimers({ doNotFake: ['queueMicrotask', 'nextTick'] })
    try {
      renderApp('/settings', new FakeAuthClient(tester))
      await act(() => jest.advanceTimersByTimeAsync(100))
      expect(asked).toBe(1)
      expect(screen.getByRole('heading', DOWN)).toBeInTheDocument()

      await act(() => jest.advanceTimersByTimeAsync(DOWN_RECHECK_MS - 1000))
      expect(asked).toBe(1) // not before the minute is up

      up = true
      await act(() => jest.advanceTimersByTimeAsync(1000))
      expect(asked).toBe(2)
    } finally {
      jest.useRealTimers()
    }
    expect(await screen.findByRole('heading', { name: 'Settings' })).toBeInTheDocument()
  })

  it('in the background it waits, and asks at once when the app is back on screen', async () => {
    let asked = 0
    let up = false
    server.use(
      http.get('*/api/v1/me', () => {
        asked += 1
        return up ? HttpResponse.json(meBody) : downAnswer()
      }),
    )
    const shown = jest.spyOn(document, 'visibilityState', 'get')
    jest.useFakeTimers({ doNotFake: ['queueMicrotask', 'nextTick'] })
    try {
      renderApp('/settings', new FakeAuthClient(tester))
      await act(() => jest.advanceTimersByTimeAsync(100))
      expect(asked).toBe(1)

      shown.mockReturnValue('hidden')
      await act(() => jest.advanceTimersByTimeAsync(DOWN_RECHECK_MS * 3))
      expect(asked).toBe(1) // no checks while nobody sees it

      up = true
      shown.mockReturnValue('visible')
      act(() => {
        document.dispatchEvent(new Event('visibilitychange'))
      })
      await act(() => jest.advanceTimersByTimeAsync(100))
      expect(asked).toBe(2)
    } finally {
      jest.useRealTimers()
      shown.mockRestore()
    }
    expect(await screen.findByRole('heading', { name: 'Settings' })).toBeInTheDocument()
  })

  it('any other failure at sign-in is still a failed sign-in', async () => {
    server.use(
      http.get('*/api/v1/me', () =>
        HttpResponse.json({ error: { code: 'internal', message: 'x' } }, { status: 500 }),
      ),
    )
    renderApp('/', new FakeAuthClient(tester))

    expect(await screen.findByText(/Sign-in failed/)).toBeInTheDocument()
    expect(screen.queryByRole('heading', DOWN)).toBeNull()
  })
})
