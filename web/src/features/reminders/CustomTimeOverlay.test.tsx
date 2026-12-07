import { fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { IPHONE_17, pretendUserAgent, resetDevice } from '../../test-utils/device'
import { CustomTimeOverlay } from './CustomTimeOverlay'

// Chrome's reduced user agent on Android ("Android 10; K" whatever the version).
const ANDROID =
  'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Mobile Safari/537.36'

/** 14 Oct 2026, 10:00 in the test zone (UTC). */
const NOW = new Date('2026-10-14T10:00:00Z')

/** Which inputs Chrome was asked to open, by name. */
let opened: string[] = []
let refuse = false

beforeEach(() => {
  opened = []
  refuse = false
  Object.defineProperty(HTMLInputElement.prototype, 'showPicker', {
    configurable: true,
    value(this: HTMLInputElement) {
      if (refuse) throw new DOMException('needs a tap', 'NotAllowedError')
      opened.push(this.getAttribute('aria-label') ?? '')
    },
  })
})
afterEach(() => {
  Reflect.deleteProperty(HTMLInputElement.prototype, 'showPicker')
  resetDevice()
})

/** The overlay with its value kept like the form keeps it; `picks` records what it reported. */
function renderOverlay(start = '', fallbackTime = '09:00') {
  const picks: string[] = []
  function Form() {
    const [value, setValue] = useState(start)
    return (
      <CustomTimeOverlay
        inputRef={null}
        value={value}
        now={NOW}
        fallbackTime={fallbackTime}
        onPick={(v) => {
          picks.push(v)
          setValue(v)
        }}
        onLeave={() => {}}
      />
    )
  }
  render(<Form />)
  return picks
}

const field = (name: string) => {
  const input = screen.getByLabelText(name)
  if (!(input instanceof HTMLInputElement)) throw new Error(`no input ${name}`)
  return input
}

test('iPhone and computers keep one combined date-and-time field', () => {
  pretendUserAgent(IPHONE_17)
  renderOverlay()
  expect(field('Custom date and time').type).toBe('datetime-local')
  expect(screen.queryByLabelText('Custom date')).not.toBeInTheDocument()
})

test('Android: the chip opens a date field, the month calendar, from today on', () => {
  pretendUserAgent(ANDROID)
  renderOverlay()
  const date = field('Custom date')
  expect(date.type).toBe('date')
  expect(date.min).toBe('2026-10-14')
  expect(screen.queryByLabelText('Custom date and time')).not.toBeInTheDocument()
})

test('Android: a picked day is kept with the default time, and the clock opens', () => {
  pretendUserAgent(ANDROID)
  const picks = renderOverlay()
  fireEvent.change(field('Custom date'), { target: { value: '2026-10-20' } })
  expect(picks).toEqual(['2026-10-20T09:00'])
  expect(opened).toEqual(['Custom time'])
  expect(field('Custom time').value).toBe('09:00')
})

test('Android: the time picked on the clock replaces the default time', () => {
  pretendUserAgent(ANDROID)
  const picks = renderOverlay()
  fireEvent.change(field('Custom date'), { target: { value: '2026-10-20' } })
  fireEvent.change(field('Custom time'), { target: { value: '18:45' } })
  expect(picks.at(-1)).toBe('2026-10-20T18:45')
})

test('Android: today, with the default time already past, starts at the next full hour', () => {
  pretendUserAgent(ANDROID)
  const picks = renderOverlay()
  fireEvent.change(field('Custom date'), { target: { value: '2026-10-14' } })
  expect(picks).toEqual(['2026-10-14T11:00'])
})

test('Android: a new day keeps the time picked before', () => {
  pretendUserAgent(ANDROID)
  const picks = renderOverlay('2026-10-20T18:45')
  fireEvent.change(field('Custom date'), { target: { value: '2026-10-22' } })
  expect(picks).toEqual(['2026-10-22T18:45'])
})

test('Android: if Chrome refuses to open the clock, the day stays picked', () => {
  pretendUserAgent(ANDROID)
  refuse = true
  const picks = renderOverlay()
  fireEvent.change(field('Custom date'), { target: { value: '2026-10-20' } })
  expect(picks).toEqual(['2026-10-20T09:00'])
})

test('Android: Clear in the calendar keeps the earlier pick', () => {
  pretendUserAgent(ANDROID)
  const picks = renderOverlay('2026-10-20T18:45')
  fireEvent.change(field('Custom date'), { target: { value: '' } })
  expect(picks).toEqual([])
})
