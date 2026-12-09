import type { Meta, StoryObj } from '@storybook/react-vite'
import { Check, Download, House } from 'lucide-react'
import { GoogleIcon } from '../../features/auth/GoogleIcon'
import { Button, ButtonLink } from './Button'

const meta = {
  title: 'UI/Button',
  component: Button,
  args: { children: 'Mark as done' },
  decorators: [
    (Story) => (
      <div className="flex gap-2.5 p-4">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof Button>

export default meta
type Story = StoryObj<typeof meta>

export const Primary: Story = {}
export const Ghost: Story = { args: { variant: 'ghost', children: 'Cancel' } }
/** White with a border: Continue with Google (Login). */
export const Surface: Story = {
  args: { variant: 'surface', size: 'lg', icon: GoogleIcon, children: 'Continue with Google' },
}
export const SurfaceLoading: Story = {
  args: { ...Surface.args, loading: true },
}
/** Cancel next to a primary action, e.g. in the sign-out confirm sheet. */
export const Neutral: Story = { args: { variant: 'neutral', size: 'lg', children: 'Cancel' } }

/** Hard-to-undo action in a confirm sheet (Delete, Discard). */
export const Danger: Story = { args: { variant: 'danger', size: 'lg', children: 'Discard' } }
/** The reminder page's button right after Done, until the page leaves (Inventory → Motion 3f). */
export const Done: Story = {
  args: { variant: 'done', size: 'lg', icon: Check, colourFade: true, children: 'Done' },
}
export const Loading: Story = { args: { loading: true, children: 'Signing in' } }
export const Disabled: Story = { args: { disabled: true } }
export const GhostLoading: Story = { args: { variant: 'ghost', loading: true, children: 'Saving' } }
export const GhostDisabled: Story = {
  args: { variant: 'ghost', disabled: true, children: 'Cancel' },
}

/** Icon before the text (any Lucide icon). */
export const WithIcon: Story = { args: { icon: House, children: 'Go home' } }

/** lg: the one hero action on a screen. */
export const Large: Story = { args: { size: 'lg', icon: Download, children: 'Install app' } }

/** While loading, the spinner takes the icon's place, so the text doesn't move. */
export const LargeLoading: Story = {
  args: { size: 'lg', icon: Download, loading: true, children: 'Install app' },
}

/** Navigation that looks like a button (e.g. "Go home"): a real link. */
export const AsLink: Story = {
  render: () => (
    <ButtonLink to="/" icon={House}>
      Go home
    </ButtonLink>
  ),
}
