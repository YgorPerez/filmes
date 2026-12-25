// The TV's one lesson (#3423): its cards have no ⋯, so a brief line says once
// on each device that a held OK opens what the ⋯ opens elsewhere.

import { listeners } from './listeners.ts'

/** Said by the line, and to a screen reader on each card. */
export const HOLD_OK = 'Segure OK para mais opções'

/** Under this key of the device's own memory, beside the size of Explorar's
 * posters: it outlives the profile, the Casa and the app's restart. */
export const HOLD_KEY = 'finder:hold-ok'

export const HOLD_HINT_MS = 8000

type Memory = {
  read: () => Promise<unknown>
  write: (memory: { known: true }) => Promise<unknown>
}

const isKnown = (kept: unknown) =>
  !!kept && typeof kept === 'object' && 'known' in kept && kept.known === true

export function holdHint({ read, write }: Memory) {
  /** None until the device answers. */
  let known: boolean | undefined
  let asked = false
  let there = false
  /** The focus got to a card since she came: on a button, a held OK opens
   * nothing. */
  let onCard = false
  let shown = false
  let timer: ReturnType<typeof setTimeout> | undefined
  const { listen, tell } = listeners()
  function show(next: boolean) {
    if (shown === next) return
    shown = next
    clearTimeout(timer)
    if (next) timer = setTimeout(() => show(false), HOLD_HINT_MS)
    tell()
  }
  function learn() {
    known = true
    // Why it was not kept changes nothing for her: she is told once more
    // after the next launch.
    void write({ known }).catch(() => undefined)
  }
  function teach() {
    if (!there || !onCard || known !== false) return
    learn()
    show(true)
  }
  /** She held OK on a card: she knows. */
  const held = () => {
    if (!known) learn()
    show(false)
  }
  return {
    shown: () => shown,
    listen,
    /** She is on Início, with titles. Returns the way out of it. */
    arrive() {
      there = true
      if (!asked) {
        asked = true
        void read().then(
          (kept) => {
            known ??= isKnown(kept)
            teach()
          },
          // Whatever kept the device from saying, it would tell her at every
          // launch: the hint is not worth that, nor a report.
          () => {
            known = true
          },
        )
      }
      teach()
      return () => {
        there = false
        onCard = false
        show(false)
      }
    },
    /** The focus is on a card of Início. */
    reachCard() {
      onCard = true
      teach()
    },
    held,
  }
}

export type HoldHint = ReturnType<typeof holdHint>
