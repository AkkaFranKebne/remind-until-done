import type { Meta, StoryObj } from '@storybook/react-vite'
import { ServerOff, WifiOff } from 'lucide-react'
import { fn } from 'storybook/test'
import { StatusMessage } from './StatusMessage'

const meta = {
  title: 'UI/StatusMessage',
  component: StatusMessage,
  args: {
    icon: ServerOff,
    title: 'rud. is down for a bit.',
    body: "It's us, not you. Your reminders are safe, but nags are paused until we're back.",
    onTryAgain: fn(),
  },
  decorators: [
    (Story) => (
      <div className="flex min-h-96 flex-col p-4">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof StatusMessage>

export default meta
type Story = StoryObj<typeof meta>

/** rud. is down (DownScreen): its database can't be reached. */
export const Down: Story = {}

/** The user tapped Try again. */
export const Checking: Story = { args: { checking: true } }

/** The offline message uses the same layout (OfflineContent). */
export const Offline: Story = {
  args: {
    icon: WifiOff,
    title: "You're completely offline.",
    body: "No connection, no cache, no rud. Even we can't nag you without the internet.",
  },
}
