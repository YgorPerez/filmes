// The app's questions (#2871): any screen asks one with `ask`, and
// `Questions` (questions.tsx), once at the app's root, draws the one open.

/** What she may answer. `danger` takes something away. */
export type Answer = { text: string; danger?: boolean; onPress: () => void }

export type Question = {
  title: string
  text?: string
  /** The safe way out: Cancelar, unless the question names it otherwise. */
  cancel?: string
  /** The answers that act, the main one first. */
  answers: readonly Answer[]
  /** No answer is the main one: they all look alike. */
  even?: boolean
}

/** A piece the TV's remote can stand on. */
export type Spot = { requestTVFocus(): void }

let open: Question | undefined
let focused: Spot | null = null
/** Where the remote stood when the question was asked, until it goes back. */
let origin: Spot | null = null
const listeners = new Set<() => void>()

function show(question: Question | undefined) {
  open = question
  for (const listener of listeners) listener()
}

/** Puts a question on the screen. It waits for her: nothing runs until she
 * picks an answer, and an outside press, Back and `cancel` only close it. */
export function ask(question: Question) {
  // One question asked from another's answer goes back to where the first
  // one started, not to the answer.
  origin ??= focused
  show(question)
}

export function closeQuestion() {
  show(undefined)
}

/** Where the remote goes once no question is open; it goes there once. */
export function questionOrigin() {
  const spot = origin
  origin = null
  return spot
}

/** The Button and a title's card tell where the TV's focus is, so what comes
 * over the page can give it back. */
export function focusOn(spot: Spot | null) {
  focused = spot
}

export const focusedSpot = () => focused

export const openQuestion = () => open

export function onQuestion(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
