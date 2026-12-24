// The TV's one lesson (#3423): its cards have no ⋯, so a brief line says once
// on each device that a held OK opens what the ⋯ opens elsewhere.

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
  let shown = false
  let timer: ReturnType<typeof setTimeout> | undefined
  const listeners = new Set<() => void>()
  const isShown = () => shown
  const listen = (listener: () => void) => {
    listeners.add(listener)
    return () => {
      listeners.delete(listener)
    }
  }
  function show(next: boolean) {
    if (shown === next) return
    shown = next
    clearTimeout(timer)
    if (next) timer = setTimeout(() => show(false), HOLD_HINT_MS)
    for (const listener of listeners) listener()
  }
  function learn() {
    known = true
    // Not kept, she is told once more after the next launch.
    void write({ known }).catch(() => undefined)
  }
  function tell() {
    if (!there || known !== false) return
    learn()
    show(true)
  }
  /** She held OK on a card: she knows. */
  const held = () => {
    if (!known) learn()
    show(false)
  }
  return {
    shown: isShown,
    listen,
    /** She is on Início, with titles. Returns the way out of it. */
    arrive() {
      there = true
      if (!asked) {
        asked = true
        void read().then(
          (kept) => {
            known ??= isKnown(kept)
            tell()
          },
          // A device that cannot say would tell her at every launch.
          () => {
            known = true
          },
        )
      }
      tell()
      return () => {
        there = false
        show(false)
      }
    },
    held,
  }
}

export type HoldHint = ReturnType<typeof holdHint>
