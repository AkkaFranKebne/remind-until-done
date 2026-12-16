import { fireEvent, render, screen } from '@testing-library/react'
import { Field } from '@base-ui/react/field'
import { useState } from 'react'
import { Switch } from './Switch'

/** A row as in Settings: Base UI's Field.Label links itself to the switch. */
function Row({ onChange = jest.fn() }: { onChange?: (on: boolean) => void }) {
  const [on, setOn] = useState(true)
  return (
    <Field.Root>
      <Field.Label>
        <span id="title">Nags that learn</span>
        <Switch
          aria-labelledby="title"
          checked={on}
          onCheckedChange={(next) => {
            setOn(next)
            onChange(next)
          }}
        />
      </Field.Label>
    </Field.Root>
  )
}

test('is a switch, named by its row', () => {
  render(<Row />)
  expect(screen.getByRole('switch', { name: 'Nags that learn' })).toBeChecked()
})

test('a tap on the switch turns it off and back on', () => {
  const onChange = jest.fn()
  render(<Row onChange={onChange} />)
  const toggle = screen.getByRole('switch', { name: 'Nags that learn' })
  fireEvent.click(toggle)
  expect(toggle).not.toBeChecked()
  fireEvent.click(toggle)
  expect(toggle).toBeChecked()
  expect(onChange.mock.calls).toEqual([[false], [true]])
})

test('a tap on the row text works too', () => {
  const onChange = jest.fn()
  render(<Row onChange={onChange} />)
  fireEvent.click(screen.getByText('Nags that learn'))
  expect(onChange).toHaveBeenCalledWith(false)
})
