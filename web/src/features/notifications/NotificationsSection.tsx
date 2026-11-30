import { cva, type VariantProps } from 'class-variance-authority'
import { Bell } from 'lucide-react'
import type { ReactNode } from 'react'
import { Button } from '../../components/ui/Button'
import { StepsCard } from '../../components/ui/StepsCard'
import { useToast } from '../../components/ui/useToast'
import { type Ios, isAndroid, readIos } from '../pwa/platform'
import { TabInstallHint } from '../pwa/TabInstallHint'
import { BatteryTip, DoNotDisturbTip, FindRud, MacMutedTip, PreviewsTip } from './DeviceTips'
import { MOVED_HERE_TOAST, useNotifications, type NotificationState } from './useNotifications'
import { ERROR, errorText } from '../../lib/api/errorText'

/**
 * The bell's tile: green when on, the error colour when blocked, gold when pushes go nowhere or
 * elsewhere (decision 65: errors are ember, nagging is amber).
 */
const bellTile = cva('flex size-8.5 shrink-0 items-center justify-center rounded-md', {
  variants: {
    look: {
      on: 'bg-tag-done text-tag-done-fg',
      blocked: 'bg-error-bg text-error-text',
      warn: 'bg-nag-low text-nag-low-fg',
      plain: 'bg-bg3 text-fg2',
    },
  },
})

const badge = cva('shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold', {
  variants: {
    on: { true: 'bg-tag-done text-tag-done-fg', false: 'bg-error-bg text-error-text' },
  },
})

type Look = NonNullable<VariantProps<typeof bellTile>['look']>

/** The row for each state (Design Inventory → Phone Screens → Settings; decision 43). */
const rows: Record<
  Exclude<NotificationState, 'blocked'>,
  { sub: string; look: Look; on?: boolean }
> = {
  'needs-install': { sub: 'Needs the installed app', look: 'plain', on: false },
  unsupported: { sub: 'Not supported in this browser', look: 'plain', on: false },
  checking: { sub: 'Checking…', look: 'plain' },
  off: { sub: 'Not on yet', look: 'plain', on: false },
  lost: { sub: 'No device registered for push', look: 'warn' },
  elsewhere: { sub: 'Pushes go to another device', look: 'warn' },
  on: { sub: 'This device is registered', look: 'on', on: true },
}

type Platform = 'iPhone' | 'iPad' | 'Android' | 'desktop'

function platformNow(): Platform {
  const ios = readIos(navigator.userAgent, navigator.maxTouchPoints)
  if (ios) return ios.device
  return isAndroid(navigator.userAgent) ? 'Android' : 'desktop'
}

const blockedBy: Record<Platform, string> = {
  iPhone: 'Blocked by iOS',
  iPad: 'Blocked by iPadOS',
  Android: 'Blocked by Android',
  desktop: 'Blocked by your browser',
}

/** How to allow notifications again: only the phone's or browser's settings can (decision 43). */
function unblockSteps(platform: Platform, ios: Ios | null): ReactNode[] {
  const back = 'Come back and pretend you never left'
  if (ios) {
    return [
      <>
        Open {ios.device} <strong>Settings</strong>
      </>,
      <FindRud key="find" ios={ios} />,
      <>
        Tap <strong>Notifications → Allow</strong>
      </>,
      back,
    ]
  }
  if (platform === 'Android') {
    return [
      <>
        Open phone <strong>Settings</strong>
      </>,
      <>
        Tap <strong>Apps → rud.</strong>
      </>,
      <>
        Tap <strong>Notifications → Allow</strong>
      </>,
      back,
    ]
  }
  return [
    <>
      Click <strong>⋮</strong> at the top of the rud. window
    </>,
    <>
      Click <strong>App info</strong>
    </>,
    <>
      Set <strong>Notifications</strong> to <strong>Allow</strong>
    </>,
    back,
  ]
}

/** An amber note with the button that registers this device. */
const warnings: Record<'lost' | 'elsewhere', { title: string; text: string; button: string }> = {
  lost: {
    title: "Pushes won't reach you.",
    text: "Registering this device didn't work. Tap below to try again.",
    button: 'Re-register this device',
  },
  elsewhere: {
    title: "Pushes won't reach you here.",
    text: 'rud. nags one device at a time, and another one took over.',
    button: 'Use this device instead',
  },
}

/**
 * Settings → Notifications: does this device get the pushes, and the one thing to do about it
 * (design doc 5.2 Settings, 5.7). Design Inventory → Phone Screens → Settings: "Notifications —
 * granted", "Notifications denied — iOS", "No device registered"; the other states: decision 43.
 */
export function NotificationsSection() {
  const { state, enable, enabling } = useNotifications()
  const toast = useToast()
  const platform = platformNow()
  const row =
    state === 'blocked'
      ? { sub: blockedBy[platform], look: 'blocked' as const, on: false }
      : rows[state]

  const turnOn = () =>
    enable({
      onSuccess: (device) => {
        if (device && state === 'elsewhere') {
          toast.success(MOVED_HERE_TOAST)
        }
      },
      onError: (error) => toast.error(errorText(error, ERROR.notifications)),
    })

  return (
    <section aria-labelledby="notifications">
      <h2
        id="notifications"
        className="border-b border-border px-1 pb-2 text-xs font-bold tracking-wider text-fg2 uppercase"
      >
        Notifications
      </h2>
      <div className="flex flex-col gap-3 border-b border-border px-3.5 py-3.5">
        <div className="flex items-center gap-3.5">
          <span aria-hidden="true" className={bellTile({ look: row.look })}>
            <Bell size={17} strokeWidth={1.75} />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-base font-medium">Push notifications</p>
            <p className="text-sm text-fg2">{row.sub}</p>
          </div>
          {row.on === undefined ? null : (
            <span className={badge({ on: row.on })}>{row.on ? 'On' : 'Off'}</span>
          )}
        </div>

        {state === 'needs-install' ? <TabInstallHint /> : null}

        {state === 'on' ? (
          <>
            <PreviewsTip />
            <DoNotDisturbTip />
            <BatteryTip />
            <MacMutedTip />
          </>
        ) : null}

        {state === 'off' ? (
          <>
            <p className="text-sm text-fg2">
              Tap Enable to get nagged. Without this, rud. is just a list.
            </p>
            <Button loading={enabling} onClick={turnOn}>
              Enable notifications
            </Button>
          </>
        ) : null}

        {state === 'blocked' ? (
          <StepsCard
            tone="warn"
            title="How to turn on notifications"
            steps={unblockSteps(platform, readIos(navigator.userAgent, navigator.maxTouchPoints))}
          />
        ) : null}

        {state === 'lost' || state === 'elsewhere' ? (
          <>
            <p className="rounded-md bg-nag-low px-3 py-2.5 text-sm text-nag-low-fg">
              <strong>{warnings[state].title}</strong> {warnings[state].text}
            </p>
            <Button loading={enabling} onClick={turnOn}>
              {warnings[state].button}
            </Button>
          </>
        ) : null}
      </div>
    </section>
  )
}
