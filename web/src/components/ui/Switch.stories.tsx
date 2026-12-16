import type { Meta, StoryObj } from '@storybook/react-vite'
import { Field } from '@base-ui/react/field'
import { useState } from 'react'
import { Switch } from './Switch'

const meta = {
  title: 'UI/Switch',
  component: Switch,
  parameters: {
    docs: {
      description: {
        component:
          'On/off switch on Base UI Switch. Track 44 × 24 px, knob 20 px; on is accent-solid, off fg3. Put it in a `<label>` so the whole row is the tap target. Design Inventory → Components → "Switch".',
      },
    },
  },
} satisfies Meta<typeof Switch>

export default meta
type Story = StoryObj<typeof meta>

export const On: Story = { args: { checked: true, 'aria-label': 'Nags that learn' } }

export const Off: Story = { args: { checked: false, 'aria-label': 'Nags that learn' } }

/** In a row, as in Settings: tap the text or the switch. */
export const InARow: Story = {
  render: function InARow() {
    const [on, setOn] = useState(true)
    return (
      <Field.Root>
        <Field.Label className="flex min-h-11 max-w-80 cursor-pointer items-center gap-3 text-base font-medium">
          <span id="row-title" className="flex-1">
            Nags that learn
          </span>
          <Switch aria-labelledby="row-title" checked={on} onCheckedChange={setOn} />
        </Field.Label>
      </Field.Root>
    )
  },
}
