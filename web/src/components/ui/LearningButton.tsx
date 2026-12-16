import { cva } from 'class-variance-authority'
import { Sparkles } from 'lucide-react'
import { IconLink } from './IconButton'

/** The same two colours on every screen: it doesn't take the screen's tone like Settings does. */
const learningTone = cva('', {
  variants: {
    on: { true: 'text-on-grad', false: 'text-on-grad-fg2' },
  },
})

/** The id of the Settings row this opens (Settings → Nags that learn). */
export const LEARNING_ROW_ID = 'nags-that-learn'

/**
 * The TopBar's "Nags that learn" icon (rud. 2.0 doc 10.2): Lucide Sparkles, left of Settings.
 * On: filled, in on-grad, the logo's violet. Off: an outline only, in on-grad-fg2. Filled against
 * outline tells them apart without colour (the two are nearly as dark); the label says it too.
 * A tap opens Settings at the switch.
 * Design Inventory → Components → TopBar · FAB → "TopBar: Nags that learn icon".
 */
export function LearningButton({ on }: { on: boolean }) {
  return (
    <IconLink
      to="/settings"
      hash={LEARNING_ROW_ID}
      icon={Sparkles}
      filled={on}
      label={
        on
          ? 'Nags that learn is on. Open in Settings.'
          : 'Nags that learn is off. Open in Settings.'
      }
      className={learningTone({ on })}
    />
  )
}
