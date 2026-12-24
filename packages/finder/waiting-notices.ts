// What waits for the profile in use on the TV (#3425): the Faixa da Política
// and the Notas to settle. They stand at the top of Você, and Você has a mark
// in the menu while there is any.
import {
  closeFailureNotice,
  failureNoticeShown,
  failureReports,
  type FailureReports,
} from './app-failure-report.ts'
import { listeners } from './listeners.ts'
import { pendingRatings, type PendingRating } from './pending-ratings.ts'

type Body = Record<string, unknown>

type Waiting = {
  failureNotice: FailureReports['notice']
  ratings: readonly PendingRating[]
}

type Viewer = {
  /** Who chooses, in a group. */
  person: string
  /** Notas are settled by one Pessoa alone, never in a group. */
  alone: boolean
  /** Tells the device she is the one in use. Reading the profiles, as Você
   * does, leaves it with nobody, and it answers no Nota then. */
  choose: () => Promise<unknown>
}

const NOTHING: Waiting = { failureNotice: undefined, ratings: [] }

/** How many wait; Você has the mark while there is one. */
export const waitingCount = ({ failureNotice, ratings }: Waiting) =>
  ratings.length + (failureNotice ? 1 : 0)

/** Whether `action` changes what waits here. */
const settles = (action: string, body: Body) =>
  action === 'notas-pendentes'
    ? 'id' in body
    : action === 'relatorios' && ('automatic' in body || 'notice' in body)

export function waitingNotices<Answer>(
  request: (action: string, body: Body) => Promise<Answer>,
) {
  const pending = pendingRatings(request)
  let viewer: Viewer | undefined
  let waiting = NOTHING
  // Closing the strip makes the reading that was on its way old.
  let noticeTurn = 0
  const { listen, tell } = listeners()
  const set = (next: Partial<Waiting>) => {
    const after = { ...waiting, ...next }
    if (JSON.stringify(after) === JSON.stringify(waiting)) return
    waiting = after
    tell()
  }

  /** Reads the strip, and says whether her profile is open. */
  async function readNotice(who: Viewer) {
    const mine = ++noticeTurn
    const reports = await failureReports(request, who.person).catch(
      // No connection, or her PIN is due, which Você says and asks: what was
      // known stays, and the next reading asks again.
      () => undefined,
    )
    if (reports === undefined) return false
    if (who === viewer && mine === noticeTurn)
      set({ failureNotice: reports?.notice })
    return true
  }

  async function read() {
    const who = viewer
    if (!who) return
    const { person, alone, choose } = who
    const notice = readNotice(who)
    if (!alone) return void (await notice)
    const chosen = notice.then(async (open) => {
      // Only an open profile is chosen: the device would take a locked one
      // out of use.
      // A choice it did not keep leaves the answer below empty, as on Início.
      if (open && who === viewer) await choose().catch(() => undefined)
    })
    const ratings = await pending.read(person, chosen).catch(
      // The device could not read its own store: what was known stays, and
      // the next reading asks again.
      () => undefined,
    )
    // From a locked profile, none is no answer.
    if (ratings && (ratings.length || (await notice))) set({ ratings })
  }

  return {
    now: () => waiting,
    listen,
    /** Who is watching now; none outside a profile. */
    follow(next: Viewer | undefined) {
      const same =
        next?.person === viewer?.person && next?.alone === viewer?.alone
      viewer = next
      pending.leave()
      if (!same) set(NOTHING)
      void read()
    },
    read,
    /** The strip was on her screen. */
    async seen(this: void) {
      const who = viewer
      if (!who || waiting.failureNotice !== 'new') return
      const kept = await failureNoticeShown(request, who.person)
      if (kept && who === viewer && waiting.failureNotice === 'new')
        set({ failureNotice: 'shown' })
    },
    /** "Entendi", or on her way to the switch. */
    close(this: void) {
      if (!viewer) return
      noticeTurn++
      set({ failureNotice: undefined })
      closeFailureNotice(request, viewer.person)
    },
    /** Keeps the Nota of this device (`mine`) or the saved one. False when it
     * failed, and the Nota is still there. */
    async decide(this: void, rating: PendingRating, mine: boolean) {
      if (!viewer) return true
      const ratings = await pending.decide(viewer.person, rating, mine)
      if (ratings) set({ ratings })
      return ratings !== null
    },
    /** `request` for the other pages that can settle something, the title's
     * and the switch of Relatórios de falha: what waits is read again after
     * one that did. */
    async requestAndReread(this: void, action: string, body: Body) {
      const answer = await request(action, body)
      if (settles(action, body)) void read()
      return answer
    },
  }
}

export type WaitingNotices = ReturnType<typeof waitingNotices>
