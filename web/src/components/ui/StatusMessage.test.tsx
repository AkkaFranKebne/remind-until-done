import { fireEvent, render, screen } from '@testing-library/react'
import { ServerOff } from 'lucide-react'
import { StatusMessage } from './StatusMessage'

const props = {
  icon: ServerOff,
  title: 'rud. is down for a bit.',
  body: 'A line.',
}

test('the heading takes focus, so a screen reader says what happened', () => {
  render(<StatusMessage {...props} onTryAgain={() => {}} />)
  expect(screen.getByRole('heading', { name: 'rud. is down for a bit.' })).toHaveFocus()
  expect(screen.getByText('A line.')).toBeInTheDocument()
})

test('Try again calls back, and shows as busy while checking', () => {
  const onTryAgain = jest.fn()
  const { rerender } = render(<StatusMessage {...props} onTryAgain={onTryAgain} />)
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
  expect(onTryAgain).toHaveBeenCalledTimes(1)

  rerender(<StatusMessage {...props} checking onTryAgain={onTryAgain} />)
  expect(screen.getByRole('button', { name: 'Try again' })).toHaveAttribute('aria-busy', 'true')
})
