import { Field } from '@base-ui/react/field'
import { useLocation } from '@tanstack/react-router'
import { cva } from 'class-variance-authority'
import { Sparkles } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { ConfirmSheet } from '../../components/ui/ConfirmSheet'
import { LEARNING_ROW_ID } from '../../components/ui/LearningButton'
import { Switch } from '../../components/ui/Switch'
import { useMe } from '../auth/useMe'
import { useSavePreferences } from './useSavePreferences'

/** The tracking release's texts (M8). The AI release (M12) changes them: Inventory → UX Copy. */
const TEXT = {
  on: 'rud. learns which of its own lines get you moving. Your reminders stay out of it.',
  off: 'Not learning.',
  sheet: 'rud. forgets which of its lines worked for you.',
}

/** Filled violet tile while learning, a grey one with an outline icon when off. */
const iconTile = cva('flex size-8.5 shrink-0 items-center justify-center rounded-md', {
  variants: {
    on: { true: 'bg-accent-bg text-accent', false: 'bg-bg3 text-fg2' },
  },
})

/**
 * Settings → Preferences → "Nags that learn" (rud. 2.0 doc 10.3): the switch for
 * `personalisedLines`. Turning it on saves at once; turning it off asks first ("Stop learning?"),
 * because the API then deletes what was learned. Both save through PATCH /me with the "Noted."
 * toast. Opened from the TopBar's Sparkles icon (`/settings#nags-that-learn`), it puts focus on
 * the switch; focus() also scrolls it into view, without a smooth scroll.
 * Design Inventory → Phone Screens → Settings → "rud. 2.0: the Nags that learn switch and its
 * TopBar icon", Components → "Switch".
 */
export function LearningSetting() {
  const me = useMe()
  const save = useSavePreferences()
  const [confirming, setConfirming] = useState(false)
  const switchRef = useRef<HTMLElement>(null)
  const hash = useLocation({ select: (location) => location.hash })

  // Syncing with the DOM (focus), so an effect: it runs once the row is on screen.
  useEffect(() => {
    if (hash === LEARNING_ROW_ID) switchRef.current?.focus()
  }, [hash])

  if (!me) return null
  const on = me.personalisedLines

  /** The switch was tapped: `next` is where the user wants it to go. */
  function onToggle(next: boolean) {
    if (next) {
      save.mutate({ personalisedLines: true })
    } else {
      setConfirming(true)
    }
  }

  function stopLearning() {
    save.mutate({ personalisedLines: false }, { onSettled: () => setConfirming(false) })
  }

  return (
    <>
      {/* The row is the switch's label: a tap anywhere on it flips the switch (44 px or more). */}
      <Field.Root id={LEARNING_ROW_ID} className="border-b border-border">
        <Field.Label className="flex min-h-11 cursor-pointer items-center gap-3.5 px-3.5 py-3">
          <span aria-hidden="true" className={iconTile({ on })}>
            <Sparkles size={17} strokeWidth={1.75} fill={on ? 'currentColor' : 'none'} />
          </span>
          <span className="min-w-0 flex-1">
            <span id="learning-title" className="block text-base font-medium">
              Nags that learn
            </span>
            <span id="learning-text" className="block text-sm text-fg2">
              {on ? TEXT.on : TEXT.off}
            </span>
          </span>
          <Switch
            ref={switchRef}
            checked={on}
            onCheckedChange={onToggle}
            aria-labelledby="learning-title"
            aria-describedby="learning-text"
          />
        </Field.Label>
      </Field.Root>
      <ConfirmSheet
        open={confirming}
        onOpenChange={setConfirming}
        icon={Sparkles}
        iconTone="accent"
        title="Stop learning?"
        confirmLabel="Stop learning"
        cancelLabel="Keep it"
        confirming={save.isPending}
        onConfirm={stopLearning}
      >
        {TEXT.sheet}
      </ConfirmSheet>
    </>
  )
}
