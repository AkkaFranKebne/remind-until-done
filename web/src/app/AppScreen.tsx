import type { ReactNode } from 'react'
import { OfflineContent } from '../components/ui/OfflineContent'
import { TopBar, type TopBarTone } from '../components/ui/TopBar'
import { useMe } from '../features/auth/useMe'
import { cn } from '../lib/cn'
import { useOnline } from '../lib/online'

/**
 * The frame of every signed-in screen: the TopBar and the page content, on the screen's own
 * background. Each screen picks its look (Inventory → Phone Screens): the list sits on a
 * gradient that follows the picked tile; Settings on the plain background.
 * With no connection the offline message takes the content's place (design doc 5.3). The page stays
 * mounted, only hidden, so a draft or a filter is still there when the connection comes back.
 * The Settings icon hides too, like on the offline screen at start: Settings would only show the
 * same message, and the icon vanishing looked like a broken tap. The Nags that learn icon shows
 * and hides with it (rud. 2.0 doc 10.2).
 */
export function AppScreen({
  tone = 'plain',
  background,
  contextLine,
  tight = false,
  showSettings = true,
  under,
  children,
}: {
  /** The TopBar icon colour that fits the background. */
  tone?: TopBarTone
  /** A background class, e.g. bg-(image:--grad-shell-brand). Default: the page background. */
  background?: string
  /** The state line under the TopBar, e.g. "3 things need your attention." */
  contextLine?: string
  /** Content starts right under the TopBar (the list's tiles, as the Inventory mockup). */
  tight?: boolean
  /** The TopBar's Settings icon; off on Settings itself (Inventory → Phone Screens → Settings). */
  showSettings?: boolean
  /** A layer over the background and under everything else, e.g. the reminder page's done wash
   * (Inventory → Motion 3f). Give it absolute inset-0 -z-10. */
  under?: ReactNode
  children: ReactNode
}) {
  const online = useOnline()
  const me = useMe() // "Nags that learn", for the TopBar's Sparkles icon
  return (
    // relative isolate (only with a layer): the layer covers the whole screen, its -z-10 stays
    // inside this screen, over its background.
    <div
      className={cn(
        'flex min-h-dvh flex-col bg-bg',
        online && background,
        under && 'relative isolate',
      )}
    >
      {online ? under : null}
      <TopBar
        tone={online ? tone : 'plain'}
        contextLine={online ? contextLine : undefined}
        showSettings={showSettings && online}
        learning={me?.personalisedLines}
        slowFade={Boolean(under)}
      />
      <main
        className={cn(
          'flex flex-1 flex-col px-4 pb-[calc(1rem+env(safe-area-inset-bottom))]',
          tight ? 'pt-1' : 'pt-4',
        )}
      >
        {online ? null : <OfflineContent />}
        <div className="contents" hidden={!online}>
          {children}
        </div>
      </main>
    </div>
  )
}
