import { StepsCard } from '../../components/ui/StepsCard'
import { isAndroid, macBrowser, readIos, type Ios } from '../pwa/platform'

/** iOS 18 put every app under Settings → Apps; before that, apps were further down the list. */
export function FindRud({ ios }: { ios: Ios }) {
  const major = ios.version?.[0]
  return major === undefined || major >= 18 ? (
    <>
      Tap <strong>Apps → rud.</strong>
    </>
  ) : (
    <>
      Scroll to <strong>rud.</strong>
    </>
  )
}

/**
 * iPhone and iPad hide what a notification says on a locked phone by default (Show Previews:
 * When Unlocked): only "rud." shows. A grey card with the way to "Always" (decision 43). In
 * Settings, and on the login page (decision 74).
 */
export function PreviewsTip({ heading }: { heading?: 'h2' | 'h3' }) {
  const ios = readIos(navigator.userAgent, navigator.maxTouchPoints)
  if (!ios) return null
  return (
    <StepsCard
      tone="quiet"
      title="Nags say just “rud.” when locked?"
      heading={heading}
      steps={[
        <>
          Open {ios.device} <strong>Settings</strong>
        </>,
        <FindRud key="find" ios={ios} />,
        <>
          Tap <strong>Notifications → Show Previews</strong>
        </>,
        <>
          Pick <strong>Always</strong>
        </>,
      ]}
      footer="Your nags will be readable on the lock screen, and maybe you'll become more productive."
    />
  )
}

/**
 * macOS can mute the browser while the browser still says "allowed", so rud. can't see it and
 * looks On. A grey card with the way to unmute it, on a Mac only (decision 50).
 */
export function MacMutedTip() {
  const browser = macBrowser(navigator.userAgent, navigator.maxTouchPoints)
  if (!browser) return null
  return (
    <StepsCard
      tone="quiet"
      title="No nagging showing up on your Mac?"
      steps={[
        <>
          Open <strong>System Settings → Notifications</strong>
        </>,
        <>
          Open <strong>{browser}</strong>, and <strong>rud.</strong> if it&apos;s there. {browser}{' '}
          may show up twice: do each one.
        </>,
        <>
          Turn on <strong>Allow notifications</strong>
        </>,
        <>
          Pick <strong>Banners</strong> or <strong>Alerts</strong>
        </>,
      ]}
      footer={`macOS can mute ${browser} even when rud. says On.`}
    />
  )
}

/**
 * A web app can't override the mute switch or Do Not Disturb, but people can let rud. through Do
 * Not Disturb themselves. A grey card with the way, on iPhone, iPad and Android (decision 96). The
 * menu names come from Apple's and Google's help pages (2026-11-30). Chrome hides the Android
 * version, so the Android step names the new menu (Modes, Android 15 and later) and the old one.
 */
export function DoNotDisturbTip() {
  const ios = readIos(navigator.userAgent, navigator.maxTouchPoints)
  if (ios) {
    return (
      <StepsCard
        tone="quiet"
        title="Nags silenced by Do Not Disturb?"
        steps={[
          <>
            Open {ios.device} <strong>Settings</strong>
          </>,
          <>
            Tap <strong>Focus → Do Not Disturb</strong>
          </>,
          <>
            Tap <strong>Apps</strong> and pick <strong>Allow Notifications From</strong>
          </>,
          <>
            Tap <strong>Add Apps</strong> and pick <strong>rud.</strong>
          </>,
        ]}
        footer={
          ios.device === 'iPhone'
            ? 'Do the same for Sleep and any other Focus. Silent mode still mutes the sound. To keep the buzz, turn on Sounds & Haptics → Haptics → Play in Silent Mode.'
            : "Do the same for Sleep and any other Focus. rud. doesn't believe in rest."
        }
      />
    )
  }
  if (!isAndroid(navigator.userAgent)) return null
  return (
    <StepsCard
      tone="quiet"
      title="Nags silenced by Do Not Disturb?"
      steps={[
        <>
          Open phone <strong>Settings</strong>
        </>,
        <>
          Tap <strong>Modes → Do Not Disturb</strong>. No Modes? Tap{' '}
          <strong>Notifications → Do Not Disturb</strong>.
        </>,
        <>
          Tap <strong>Apps</strong>
        </>,
        <>
          Add <strong>rud.</strong>
        </>,
      ]}
      footer="Everything else stays quiet. rud. gets through. A phone on silent still wins."
    />
  )
}

/**
 * Nags that wait until the phone is unlocked: Android's Doze holds back background work while
 * the screen is off, and on Android rud.'s pushes come in through Chrome. A grey card with the
 * way to let Chrome run in the background, on Android only (decision 97). The menu names come
 * from Google's Pixel help (2026-11-30); other makers name them differently. Android 14 lists
 * Unrestricted right on App battery usage (seen on a Pixel 5, whose last Android is 14); newer
 * Android puts it under Allow background usage, so the last step covers both.
 */
export function BatteryTip() {
  if (!isAndroid(navigator.userAgent)) return null
  return (
    <StepsCard
      tone="quiet"
      title="Nags only show up when you unlock?"
      steps={[
        <>
          Open phone <strong>Settings</strong>
        </>,
        <>
          Tap <strong>Apps → See all apps → Chrome</strong>
        </>,
        <>
          Tap <strong>App battery usage</strong>
        </>,
        <>
          Pick <strong>Unrestricted</strong>. Don&apos;t see it? Tap{' '}
          <strong>Allow background usage</strong> first.
        </>,
      ]}
      footer="rud.'s nags ride in Chrome, so Chrome has to stay awake. If rud. is in the list too, do the same for it."
    />
  )
}
