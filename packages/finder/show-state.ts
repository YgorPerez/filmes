// Pausado and Larguei (#4190): the words of the two, and what each button asks the server, the same on every client.
// Client-safe.

/** The engine's `ShowState`. */
export type ShowState = 'paused' | 'left'

const SHOW_STATE = {
  paused: { label: 'Pausado', action: 'pausar' },
  left: { label: 'Larguei', action: 'largar' },
} as const satisfies Record<ShowState, { label: string; action: string }>

/** Takes either one off. */
const UNSET = 'retomar'

/** What `acao` says to set or to take off a state. */
export const SHOW_STATE_ACTIONS = {
  [SHOW_STATE.paused.action]: 'paused',
  [SHOW_STATE.left.action]: 'left',
  [UNSET]: null,
} as const satisfies Record<string, ShowState | null>

export type ShowStateAction = keyof typeof SHOW_STATE_ACTIONS

export const isShowStateAction = (action: string): action is ShowStateAction =>
  Object.hasOwn(SHOW_STATE_ACTIONS, action)

/** The two buttons of a série's sheet: the one that is on takes itself off. */
export const showStateChoices = (now: ShowState | null) =>
  (['paused', 'left'] as const).map((state) => {
    const { label, action } = SHOW_STATE[state]
    const on = state === now
    return { state, label, on, action: on ? UNSET : action }
  })
