// The Notas to settle of one Pessoa, as the device keeps them: the phone
// shows them on Início (viewing-choices.tsx), the TV in Você
// (waiting-notices.ts).
import { actionFailed } from './app-failure-report.ts'

/** Two Notas of the same watch, to settle. */
export type PendingRating = {
  id: string
  title: string
  day: string
  /** The Nota of this device, 1 to 10. */
  mine: number
  /** The saved one; 0 without one. */
  current: number
}

type Body = Record<string, unknown>

export function pendingRatings(
  request: (action: string, body: Body) => Promise<unknown>,
) {
  // A decision makes the reading that was on its way old, and leaving the
  // page makes both.
  let turn = 0
  let visit = 0
  const ask = async (body: Body) =>
    ((await request('notas-pendentes', body)) as { choices: PendingRating[] })
      .choices
  return {
    /** Drops every answer still on its way. */
    leave() {
      turn++
      visit++
    },
    /** What waits for `person`, asked after `ready`; none when the answer
     * came too late to count. */
    async read(person: string, ready?: Promise<unknown>) {
      const mine = ++turn
      await ready
      if (mine !== turn) return undefined
      try {
        const rows = await ask({ person })
        return mine === turn ? rows : undefined
      } catch (error) {
        // The failure of a reading nobody waits for any more is no news.
        if (mine !== turn) return undefined
        throw error
      }
    },
    /** Keeps the Nota of this device (`mine`) or the saved one. What is left,
     * or none when the page was left meanwhile; null when it failed, and the
     * Nota is still there to be settled. */
    async decide(
      person: string,
      { id, current }: PendingRating,
      mine: boolean,
    ) {
      turn++
      const here = visit
      try {
        const rows = await ask({ person, id, current, mine })
        return here === visit ? rows : undefined
      } catch (error) {
        // The device settles it in its own store, with or without a network.
        actionFailed('settle_rating', error, [person])
        return null
      }
    },
  }
}
