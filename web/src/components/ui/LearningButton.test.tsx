import { render, screen } from '@testing-library/react'
import { WithRouter } from '../../test-utils/withRouter'
import { LearningButton } from './LearningButton'

function renderButton(on: boolean) {
  return render(
    <WithRouter>
      <LearningButton on={on} />
    </WithRouter>,
  )
}

test('on: says so, opens Settings at the switch, and the icon is filled', async () => {
  renderButton(true)
  const link = await screen.findByRole('link', { name: 'Nags that learn is on. Open in Settings.' })
  expect(link).toHaveAttribute('href', '/settings#nags-that-learn')
  expect(link.querySelector('svg')).toHaveAttribute('fill', 'currentColor')
})

test('off: says so, still opens Settings at the switch, and the icon is an outline', async () => {
  renderButton(false)
  const link = await screen.findByRole('link', {
    name: 'Nags that learn is off. Open in Settings.',
  })
  expect(link).toHaveAttribute('href', '/settings#nags-that-learn')
  expect(link.querySelector('svg')).toHaveAttribute('fill', 'none')
})
