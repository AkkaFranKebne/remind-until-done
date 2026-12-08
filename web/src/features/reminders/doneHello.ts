import { useEffect, useState } from 'react'

/**
 * Inventory → Motion 3e "Done list hello": after Done on the reminder page, the Done list's rows
 * hop and the reminder just done sparkles, once.
 *
 * "Once" is a flag in memory, not in the address or the history: Back to the list, a reload or
 * a tap on the Done tile must not play it again. The reminder page sets it as it leaves; the list
 * takes it when it opens.
 */
let pending: string | null = null

/** The reminder page, as it leaves for the Done list: say hello for this reminder. */
export function sayDoneHello(id: string) {
  pending = id
}

/** A little past the last sparkle (about 1.1 s): then the classes go, and nothing can replay. */
export const HELLO_MS = 1500

/**
 * The list: the id of the reminder to say hello for, or null. Taken once, when the list opens.
 * The hello ends HELLO_MS after the rows first show (`ready`), or at once when the list shows
 * something other than the Done list (`active` false).
 */
export function useDoneHello({ active, ready }: { active: boolean; ready: boolean }) {
  // Read on the first render, cleared in an effect: React may render twice, but runs this
  // initial value only for the first mount (a StrictMode remount keeps the state).
  const [id, setId] = useState(() => pending)
  useEffect(() => {
    pending = null
  }, [])

  const settle = ready || !active
  useEffect(() => {
    if (id === null || !settle) return
    const timer = window.setTimeout(() => setId(null), active ? HELLO_MS : 0)
    return () => window.clearTimeout(timer)
  }, [id, settle, active])

  return active ? id : null
}
