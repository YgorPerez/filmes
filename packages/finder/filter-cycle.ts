// The seat map's cycle (#2941, D10 of #2937), the same on the site, the
// phone and the TV: a tap includes a value, the next excludes it, the third
// takes it off. A facet that excludes nothing stays on and off. Client-safe.

export type TriState = 'include' | 'exclude' | 'none'

/** The next state of a value on a tap. */
export function nextTriState(state: TriState): TriState {
  if (state === 'none') return 'include'
  if (state === 'include') return 'exclude'
  return 'none'
}

export const CYCLE_WORDS = {
  hint: 'Um toque inclui, outro exclui, o terceiro tira.',
  /** The TV's: its remote presses OK. */
  remoteHint: 'OK inclui, OK de novo exclui, mais um OK tira.',
}

/** What a screen reader hears after a value's name, never by colour alone. */
export const stateWord = (state: TriState) =>
  state === 'none' ? '' : state === 'include' ? ', incluído' : ', excluído'
