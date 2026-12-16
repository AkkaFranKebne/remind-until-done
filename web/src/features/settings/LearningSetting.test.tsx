import { fireEvent, screen, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import type { User } from '../../lib/api/generated/model'
import { server } from '../../mocks/server'
import { FakeAuthClient, tester } from '../../test-utils/fakeAuthClient'
import { mockMe, renderApp, testMe } from '../../test-utils/renderApp'

/** PATCH /me bodies that change the switch (the time zone sync sends its own). Answers with
 * `user` plus the changes, so the time zone sync keeps the switch where the test set it. */
function recordSwitchPatches(answer: 'ok' | 'refuse' = 'ok', user: User = testMe) {
  const patches: unknown[] = []
  server.use(
    http.patch('*/api/v1/me', async ({ request }) => {
      const body: unknown = await request.json()
      const fields = typeof body === 'object' && body !== null ? body : {}
      if (!('personalisedLines' in fields)) return HttpResponse.json({ ...user, ...fields })
      patches.push(fields)
      if (answer === 'refuse') {
        return HttpResponse.json({ error: { code: 'internal', message: 'No' } }, { status: 500 })
      }
      return HttpResponse.json({ ...user, ...fields })
    }),
  )
  return patches
}

const learningSwitch = () => screen.findByRole('switch', { name: 'Nags that learn' })

describe('Settings → Nags that learn', () => {
  it('on: the switch is on, with the text that says what rud. learns', async () => {
    mockMe()
    renderApp('/settings', new FakeAuthClient(tester))

    expect(await learningSwitch()).toBeChecked()
    expect(await learningSwitch()).toHaveAccessibleDescription(
      'rud. learns which of its own lines get you moving. Your reminders stay out of it.',
    )
  })

  it('turning it off asks first, and Keep it leaves it on with nothing sent', async () => {
    mockMe()
    const patches = recordSwitchPatches()
    renderApp('/settings', new FakeAuthClient(tester))

    fireEvent.click(await learningSwitch())

    expect(
      await screen.findByRole('alertdialog', { name: 'Stop learning?' }),
    ).toHaveAccessibleDescription('rud. forgets which of its lines worked for you.')
    // Behind the open sheet the page is hidden from screen readers, so look past that.
    expect(screen.getByRole('switch', { name: 'Nags that learn', hidden: true })).toBeChecked()
    fireEvent.click(screen.getByRole('button', { name: 'Keep it' }))

    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
    expect(await learningSwitch()).toBeChecked()
    expect(patches).toEqual([])
  })

  it('Stop learning turns it off on the server, with a toast', async () => {
    mockMe()
    const patches = recordSwitchPatches()
    renderApp('/settings', new FakeAuthClient(tester))

    fireEvent.click(await learningSwitch())
    fireEvent.click(await screen.findByRole('button', { name: 'Stop learning' }))

    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
    expect(await learningSwitch()).not.toBeChecked()
    expect(await learningSwitch()).toHaveAccessibleDescription('Not learning.')
    expect(await screen.findByText('Noted.')).toBeInTheDocument()
    expect(patches).toEqual([{ personalisedLines: false }])
  })

  it('off: turning it back on saves at once, with no sheet', async () => {
    const off = { ...testMe, personalisedLines: false }
    mockMe(200, off)
    const patches = recordSwitchPatches('ok', off)
    renderApp('/settings', new FakeAuthClient(tester))

    fireEvent.click(await learningSwitch())

    await waitFor(() => expect(patches).toEqual([{ personalisedLines: true }]))
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    expect(await learningSwitch()).toBeChecked()
  })

  it('the server refuses: the switch is back on, with the error toast', async () => {
    mockMe()
    recordSwitchPatches('refuse')
    renderApp('/settings', new FakeAuthClient(tester))

    fireEvent.click(await learningSwitch())
    fireEvent.click(await screen.findByRole('button', { name: 'Stop learning' }))

    expect(await screen.findByText("Couldn't save. Try again.")).toBeInTheDocument()
    expect(await learningSwitch()).toBeChecked()
  })

  it('the TopBar icon on the list opens Settings with focus on the switch', async () => {
    mockMe()
    renderApp('/', new FakeAuthClient(tester))

    fireEvent.click(
      await screen.findByRole('link', { name: 'Nags that learn is on. Open in Settings.' }),
    )

    await waitFor(async () => expect(await learningSwitch()).toHaveFocus())
    // Settings has no TopBar icons of its own.
    expect(screen.queryByRole('link', { name: /Nags that learn/ })).not.toBeInTheDocument()
  })

  it('learning off: the TopBar icon says so', async () => {
    mockMe(200, { ...testMe, personalisedLines: false })
    renderApp('/', new FakeAuthClient(tester))

    expect(
      await screen.findByRole('link', { name: 'Nags that learn is off. Open in Settings.' }),
    ).toHaveAttribute('href', '/settings#nags-that-learn')
  })
})
