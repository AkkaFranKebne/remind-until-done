import { Switch as BaseSwitch } from '@base-ui/react/switch'
import type { ComponentProps } from 'react'
import { cn } from '../../lib/cn'

/**
 * An on/off switch, built on Base UI's Switch (a `role="switch"` the keyboard and screen readers
 * know). Track 44 × 24 px, knob 20 px: on is the accent-solid track, off the fg3 track. The knob
 * slides over --duration-fast, not at all under reduced motion.
 * Put it inside Base UI's `Field.Label` (in a `Field.Root`) with its text, so the whole row is the
 * tap target (44 px or more), and name it with `aria-labelledby` when the row also has a description.
 * Design Inventory → Components → "Switch".
 */
export function Switch({
  className,
  ...props
  // No disabled look in the Inventory yet, so no disabled prop: add both together when needed.
}: Omit<ComponentProps<typeof BaseSwitch.Root>, 'className' | 'children' | 'disabled'> & {
  className?: string
}) {
  return (
    <BaseSwitch.Root
      className={cn(
        // 2 px around the 20 px knob; it slides 44 − 2 − 2 − 20 = 20 px (translate-x-5).
        'inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full bg-fg3 p-0.5',
        'transition-colors duration-(--duration-fast) ease-(--easing-std) motion-reduce:transition-none',
        'data-checked:bg-accent-solid',
        'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent',
        className,
      )}
      {...props}
    >
      <BaseSwitch.Thumb
        className={cn(
          'size-5 rounded-full bg-on-solid shadow-sm',
          'transition-transform duration-(--duration-fast) ease-(--easing-std) motion-reduce:transition-none',
          'data-checked:translate-x-5',
        )}
      />
    </BaseSwitch.Root>
  )
}
