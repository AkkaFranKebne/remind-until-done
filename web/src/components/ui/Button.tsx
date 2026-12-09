import { Button as BaseButton } from '@base-ui/react/button'
import { Link, type LinkProps } from '@tanstack/react-router'
import type { ComponentProps, ComponentType, ReactNode } from 'react'
import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from '../../lib/cn'
import { Spinner } from './Spinner'

/**
 * Button (actions) and ButtonLink (navigation): one look, two jobs.
 * - Button is built on Base UI's Button: behaviour, focus, disabled handling.
 * - ButtonLink is a real link (TanStack <Link>), so screen readers say "link" and
 *   long-press / open-in-new-tab work. Never make a navigation a button, or the reverse.
 * Design Inventory → Components → "Done / Remind later — primary pair", "Button — loading",
 * Phone Screens → Login "Install app" (size lg) and "Continue with Google" (surface), and
 * Settings → "Sign-out confirm" (neutral Cancel), ConfirmSheet — delete (danger), and Motion 3f
 * "Done turns the page green" (done, with colourFade: the reminder page's button after Done).
 */

/**
 * What fits in the icon slot: any Lucide icon, or a brand mark with the same props
 * (GoogleIcon). Sized by the button and hidden from screen readers.
 */
export type ButtonIcon = ComponentType<{
  size?: number
  strokeWidth?: number
  'aria-hidden'?: 'true'
}>

const buttonVariants = cva(
  [
    'inline-flex items-center justify-center rounded-md text-base',
    'cursor-pointer active:opacity-80 motion-reduce:transition-none',
    // Base UI marks disabled (and loading) buttons with data-disabled.
    'data-disabled:cursor-not-allowed data-disabled:opacity-40 data-disabled:active:opacity-40',
    'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent',
  ],
  {
    variants: {
      variant: {
        // accent-solid, not accent: white text on the light dark-mode accent is unreadable. Dark mode
        // uses a lighter solid than light mode (decision 65), so it shows on the dark page.
        primary: 'bg-accent-solid text-on-solid',
        ghost: 'border-strong border-accent bg-transparent text-accent',
        // Quiet second choice next to a primary one (Cancel in a confirm sheet).
        neutral: 'bg-bg3 text-fg2',
        // Card-coloured with a border: "Continue with Google" (Google's own button style).
        surface: 'border-strong border-border bg-bg2 text-fg',
        // Hard-to-undo actions in a confirm sheet: Delete, Discard (Inventory → ConfirmSheet "red danger").
        danger: 'bg-error text-on-solid',
        // The reminder page's button right after Done, until the page leaves (Inventory → Motion 3f).
        done: 'bg-tile-done text-tag-done-fg',
      },
      /** Colours fade slowly when the variant changes (state-fade, Inventory → Motion 3f). */
      colourFade: {
        true: 'state-fade',
        false: 'transition-opacity duration-(--duration-fast)',
      },
      /** md: everyday buttons (48px). lg: the one hero action on a screen (52px, Install app). */
      size: {
        md: 'h-12 gap-1.5 px-5 font-semibold',
        lg: 'h-13 gap-2 px-6 font-bold',
      },
    },
    defaultVariants: { variant: 'primary', size: 'md', colourFade: false },
  },
)

type Variants = Omit<VariantProps<typeof buttonVariants>, 'colourFade'>
export type ButtonVariant = NonNullable<Variants['variant']>
export type ButtonSize = NonNullable<Variants['size']>

/** The icon (or spinner) slot plus the label. Fixed-size slot, so the label never moves. */
function Content({
  size,
  variant,
  icon: Icon,
  loading = false,
  children,
}: {
  size: ButtonSize
  variant: ButtonVariant
  icon?: ButtonIcon
  loading?: boolean
  children: ReactNode
}) {
  return (
    <>
      {loading || Icon ? (
        <span
          className={`inline-flex shrink-0 items-center justify-center ${size === 'lg' ? 'size-5' : 'size-4'}`}
        >
          {loading ? (
            <Spinner
              size={size === 'lg' ? 'md' : 'sm'}
              decorative
              onAccent={variant === 'primary'}
            />
          ) : Icon ? (
            <Icon size={size === 'lg' ? 20 : 16} strokeWidth={2} aria-hidden="true" />
          ) : null}
        </span>
      ) : null}
      {children}
    </>
  )
}

type Shared = {
  variant?: ButtonVariant
  size?: ButtonSize
  /** An icon before the text, e.g. icon={Download}. Sized and hidden from screen readers. */
  icon?: ButtonIcon
  className?: string
  children: ReactNode
}

/** For actions: Mark as done, Save, Install app. */
export function Button({
  variant = 'primary',
  size = 'md',
  icon,
  loading = false,
  disabled = false,
  colourFade = false,
  className = '',
  children,
  ...rest
}: Shared &
  Omit<ComponentProps<typeof BaseButton>, 'className' | 'render' | 'children'> & {
    /** Shows a spinner (in the icon's place), ignores clicks, keeps keyboard focus. */
    loading?: boolean
    /** A variant change fades its colours (the reminder page's Mark as done → Done). */
    colourFade?: boolean
  }) {
  return (
    <BaseButton
      // While loading it's disabled but keeps keyboard focus (focus doesn't jump to the top).
      disabled={disabled || loading}
      focusableWhenDisabled={loading}
      aria-busy={loading || undefined}
      className={cn(buttonVariants({ variant, size, colourFade }), className)}
      {...rest}
    >
      <Content size={size} variant={variant} icon={icon} loading={loading}>
        {children}
      </Content>
    </BaseButton>
  )
}

/** For navigation that looks like a button: Go home. A real link (TanStack <Link>). */
export function ButtonLink({
  variant = 'primary',
  size = 'md',
  icon,
  className = '',
  children,
  ...linkProps
}: Shared & Omit<LinkProps, 'className' | 'children'>) {
  return (
    <Link className={cn(buttonVariants({ variant, size }), className)} {...linkProps}>
      <Content size={size} variant={variant} icon={icon}>
        {children}
      </Content>
    </Link>
  )
}
