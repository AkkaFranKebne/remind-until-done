import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import type { Reminder } from '../../lib/api/generated/model'
import { server } from '../../mocks/server'
import { FakeAuthClient, tester } from '../../test-utils/fakeAuthClient'
import { aReminder, mockReminders } from '../../test-utils/reminders'
import { mockMe, renderApp } from '../../test-utils/renderApp'

beforeEach(() => mockMe())

const ID = '00000000-0000-4000-8000-00000000abcd'

/** The fake API knows this one reminder, and Done works on it. */
function mockReminder(over: Partial<Reminder> = {}) {
  let current = aReminder({ id: ID, title: 'Call the bank', ...over })
  server.use(
    http.get(`*/api/v1/reminders/${ID}`, () => HttpResponse.json(current)),
    http.post(`*/api/v1/reminders/${ID}/done`, () => {
      current = { ...current, status: 'done', doneAt: new Date().toISOString() }
      return HttpResponse.json(current)
    }),
  )
}

const openPage = () => renderApp(`/r/${ID}`, new FakeAuthClient(tester))

/** A little longer than the done pause (2 s). In act: an open sheet keeps animating meanwhile. */
const pastThePause = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 2300)))

test('Done: after a moment the page leaves for the Done list', async () => {
  mockReminder({ status: 'sent', nagCount: 2 })
  mockReminders({ done: [aReminder({ id: ID, title: 'Call the bank', status: 'done' })] })
  // jsdom has no view transitions: this one just runs the page change, and counts.
  const startViewTransition = jest.fn((update: () => Promise<void>) => {
    const finished = update()
    return { finished, ready: finished, updateCallbackDone: finished }
  })
  Object.defineProperty(document, 'startViewTransition', {
    configurable: true,
    value: startViewTransition,
  })
  const router = openPage()

  fireEvent.click(await screen.findByRole('button', { name: 'Mark as done' }))

  // The done state shows first...
  expect(await screen.findByText('Completed')).toBeInTheDocument()
  expect(router.state.location.pathname).toBe(`/r/${ID}`)
  // ...then the list, on the Done tile.
  await waitFor(() => expect(router.state.location.pathname).toBe('/'), { timeout: 4000 })
  expect(router.state.location.search).toEqual({ show: 'done' })
  expect(startViewTransition).toHaveBeenCalled()
  Reflect.deleteProperty(document, 'startViewTransition')
})

test('Done: a sheet opened in that moment holds the page', async () => {
  mockReminder({ status: 'sent', nagCount: 2 })
  const router = openPage()

  fireEvent.click(await screen.findByRole('button', { name: 'Mark as done' }))
  await screen.findByText('Completed')
  fireEvent.click(screen.getByRole('button', { name: 'Edit' }))

  await pastThePause()
  expect(router.state.location.pathname).toBe(`/r/${ID}`)
})

test('Done: the delete sheet holds the page too, and Keep it lets it leave', async () => {
  mockReminder({ status: 'sent', nagCount: 2 })
  mockReminders({ done: [aReminder({ id: ID, title: 'Call the bank', status: 'done' })] })
  const router = openPage()

  fireEvent.click(await screen.findByRole('button', { name: 'Mark as done' }))
  await screen.findByText('Completed')
  const [trash] = screen.getAllByRole('button', { name: 'Delete' })
  if (!trash) throw new Error('no Delete button')
  fireEvent.click(trash)
  const sheet = await screen.findByRole('alertdialog', { name: 'Delete this reminder?' })

  await pastThePause()
  expect(router.state.location.pathname).toBe(`/r/${ID}`)

  fireEvent.click(within(sheet).getByRole('button', { name: 'Keep it' }))
  await waitFor(() => expect(router.state.location.pathname).toBe('/'), { timeout: 4000 })
}, 10_000)

test('Done: the page turns green from the tap, before the server answers', async () => {
  mockReminder({ status: 'sent', nagCount: 2 })
  // The server holds its answer until the test lets it go.
  let answer = () => {}
  const held = new Promise<void>((resolve) => (answer = resolve))
  server.use(
    http.post(`*/api/v1/reminders/${ID}/done`, async () => {
      await held
      return HttpResponse.json(
        aReminder({
          id: ID,
          title: 'Call the bank',
          status: 'done',
          doneAt: new Date().toISOString(),
        }),
      )
    }),
  )
  openPage()
  fireEvent.click(await screen.findByRole('button', { name: 'Mark as done' }))

  // At once: the wash grows (Inventory → Motion 3f), the button says Done, no spinner.
  const wash = screen.getByTestId('done-wash')
  await waitFor(() => expect(wash).toHaveAttribute('data-on'))
  expect(wash).toHaveClass('done-wash', 'bg-(image:--grad-detail-done)')
  const button = screen.getByRole('button', { name: 'Done' })
  // Waiting for the server: busy for screen readers, but no spinner, the wash shows it.
  expect(button).toHaveAttribute('aria-busy', 'true')
  expect(button.querySelector('[role="status"], .animate-spin, .animate-spin-fast')).toBeNull()
  // Under the wash, the page keeps the gradient it had: it still grows over it.
  expect(wash.parentElement).toHaveClass('bg-(image:--grad-detail-nag-low)')

  // Before the server said yes, a tap on Done waits.
  fireEvent.click(button)
  expect(screen.queryByText('Completed')).not.toBeInTheDocument()

  act(() => answer())
  expect(await screen.findByText('Completed')).toBeInTheDocument()
  expect(wash).toHaveAttribute('data-on')
  expect(wash.parentElement).toHaveClass('bg-(image:--grad-detail-nag-low)')
  expect(screen.getByRole('button', { name: 'Done, open the Done list' })).not.toHaveAttribute(
    'aria-busy',
  )
})

test('Done: a tap on "Done" goes to the Done list at once, with the hello', async () => {
  mockReminder({ status: 'sent', nagCount: 2 })
  mockReminders({ done: [aReminder({ id: ID, title: 'Call the bank', status: 'done' })] })
  const router = openPage()

  fireEvent.click(await screen.findByRole('button', { name: 'Mark as done' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Done, open the Done list' }))

  // Well before the 2 s pause.
  await waitFor(() => expect(router.state.location.pathname).toBe('/'), { timeout: 1000 })
  expect(router.state.location.search).toEqual({ show: 'done' })
  const [row] = await doneRows()
  expect(row).toHaveClass('animate-done-hop')
})

test('a done reminder opened later stays open', async () => {
  mockReminder({ status: 'done', doneAt: new Date().toISOString() })
  const router = openPage()

  await screen.findByText('Completed')
  // No wash: the page just has the done gradient.
  expect(screen.queryByTestId('done-wash')).not.toBeInTheDocument()
  await pastThePause()
  expect(router.state.location.pathname).toBe(`/r/${ID}`)
})

/** The Done list's row links, top to bottom. */
const doneRows = async () => {
  const list = await screen.findByRole('list', { name: 'done reminders' })
  return within(list).getAllByRole('link')
}

test('Done: the Done list says hello once, then is still', async () => {
  mockReminder({ status: 'sent', nagCount: 2 })
  const older = Array.from({ length: 7 }, (_, i) =>
    aReminder({
      id: `00000000-0000-4000-8000-00000000000${i}`,
      title: `Older ${i}`,
      status: 'done',
    }),
  )
  mockReminders({
    done: [aReminder({ id: ID, title: 'Call the bank', status: 'done' }), ...older],
  })
  const router = openPage()

  fireEvent.click(await screen.findByRole('button', { name: 'Mark as done' }))
  await waitFor(() => expect(router.state.location.pathname).toBe('/'), { timeout: 4000 })

  // The first 6 rows hop, each with its place in the stagger; the 7th and 8th stay still.
  const rows = await doneRows()
  expect(rows).toHaveLength(8)
  rows.forEach((row, i) => {
    expect(row.classList.contains('animate-done-hop')).toBe(i < 6)
  })
  expect(rows[2]).toHaveStyle({ '--i': '2' })
  // Three sparkles on the reminder just done (the newest, so the first row), none elsewhere.
  expect(rows[0]?.querySelectorAll('.animate-sparkle')).toHaveLength(3)
  expect(document.querySelectorAll('.animate-sparkle')).toHaveLength(3)
  // Decoration only: the row's name is still just its text.
  expect(rows[0]).toHaveAccessibleName(expect.stringContaining('Call the bank'))

  // Then it ends: no class left that a later render could replay.
  await act(() => new Promise<void>((resolve) => setTimeout(resolve, 1600)))
  expect(document.querySelectorAll('.animate-done-hop, .animate-sparkle')).toHaveLength(0)
}, 10_000)

test('the Done list opened another way says no hello', async () => {
  mockReminders({ done: [aReminder({ id: ID, title: 'Call the bank', status: 'done' })] })
  renderApp('/?show=done', new FakeAuthClient(tester))

  const [row] = await doneRows()
  expect(row).not.toHaveClass('animate-done-hop')
  expect(document.querySelectorAll('.animate-sparkle')).toHaveLength(0)
})
