import type { Meta, StoryObj } from '@storybook/react-vite'
import { LearningButton } from './LearningButton'

const meta = {
  title: 'UI/LearningButton',
  component: LearningButton,
  decorators: [(Story) => <div className="bg-(image:--grad-shell-brand) p-4">{Story()}</div>],
  parameters: {
    docs: {
      description: {
        component:
          'The TopBar\'s "Nags that learn" icon: Sparkles, filled in on-grad when on, an outline in on-grad-fg2 when off. A tap opens Settings at the switch. Design Inventory → Components → TopBar · FAB → "TopBar: Nags that learn icon".',
      },
    },
  },
} satisfies Meta<typeof LearningButton>

export default meta
type Story = StoryObj<typeof meta>

export const On: Story = { args: { on: true } }

export const Off: Story = { args: { on: false } }
