import { render, screen, within } from '@testing-library/react'
import { pretendUserAgent, resetDevice } from '../../test-utils/device'
import { BatteryTip, DoNotDisturbTip } from './DeviceTips'

const IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.6 Mobile/15E148 Safari/604.1'
const IPAD =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)'
const ANDROID =
  'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 Chrome/145.0.0.0 Mobile Safari/537.36'
const MAC_CHROME =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36'

afterEach(resetDevice)

/** The card's numbered steps, as read. */
function steps() {
  const card = screen
    .getByRole('heading', { name: 'Nags silenced by Do Not Disturb?' })
    .closest('div')
  if (!card) throw new Error('no tip card')
  return {
    card,
    steps: within(card)
      .getAllByRole('listitem')
      .map((li) => li.textContent),
  }
}

describe('DoNotDisturbTip: letting rud. through Do Not Disturb (decision 96)', () => {
  it('iPhone: the Focus steps, and how to keep the buzz in silent mode', () => {
    pretendUserAgent(IPHONE)
    render(<DoNotDisturbTip />)
    const { card, steps: list } = steps()
    expect(list).toEqual([
      '1Open iPhone Settings',
      '2Tap Focus → Do Not Disturb',
      '3Tap Apps and pick Allow Notifications From',
      '4Tap Add Apps and pick rud.',
    ])
    expect(card).toHaveTextContent('turn on Sounds & Haptics → Haptics → Play in Silent Mode')
  })

  it('iPad: iPad wording, and nothing about vibrating', () => {
    pretendUserAgent(IPAD, 5)
    render(<DoNotDisturbTip />)
    const { card, steps: list } = steps()
    expect(list[0]).toBe('1Open iPad Settings')
    expect(card).not.toHaveTextContent('Haptics')
  })

  it('Android: names the new menu and the old one, since Chrome hides the version', () => {
    pretendUserAgent(ANDROID)
    render(<DoNotDisturbTip />)
    const { card, steps: list } = steps()
    expect(list).toEqual([
      '1Open phone Settings',
      '2Tap Modes → Do Not Disturb. No Modes? Tap Notifications → Do Not Disturb.',
      '3Tap Apps',
      '4Add rud.',
    ])
    expect(card).toHaveTextContent('A phone on silent still wins.')
  })

  it('a computer: nothing', () => {
    pretendUserAgent(MAC_CHROME, 0)
    const { container } = render(<DoNotDisturbTip />)
    expect(container).toBeEmptyDOMElement()
  })
})

describe('BatteryTip: nags that wait for the unlock (decision 97)', () => {
  it('Android: the steps to let Chrome run in the background', () => {
    pretendUserAgent(ANDROID)
    render(<BatteryTip />)
    const card = screen
      .getByRole('heading', { name: 'Nags only show up when you unlock?' })
      .closest('div')
    if (!card) throw new Error('no tip card')
    expect(
      within(card)
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual([
      '1Open phone Settings',
      '2Tap Apps → See all apps → Chrome',
      '3Tap App battery usage',
      "4Pick Unrestricted. Don't see it? Tap Allow background usage first.",
    ])
  })

  it('iPhone and computers: nothing, they do not hold nags back like this', () => {
    pretendUserAgent(IPHONE)
    expect(render(<BatteryTip />).container).toBeEmptyDOMElement()
    pretendUserAgent(MAC_CHROME, 0)
    expect(render(<BatteryTip />).container).toBeEmptyDOMElement()
  })
})
