// What waits for the profile in use on the TV (#3425): the Faixa da Política
// and the Notas to settle. They stand at the top of Você, and Você has a mark
// in the menu while there is any.
import { failureReports, type FailureReports } from './app-failure-report.ts'

/** Two Notas of the same watch, to settle. */
export type PendingNota = {
  id: string
  title: string
  day: string
  /** The Nota of this device, 1 to 10. */
  mine: number
  /** The saved one; 0 without one. */
  current: number
}

type Body = Record<string, unknown>

type Waiting = {
  policy: FailureReports['notice']
  notas: readonly PendingNota[]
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

const NOTHING: Waiting = { policy: undefined, notas: [] }

/** How many wait; Você has the mark while there is one. */
export const waitingCount = ({ policy, notas }: Waiting) =>
  notas.length + (policy ? 1 : 0)

export function waitingNotices<Answer>(
  request: (action: string, body: Body) => Promise<Answer>,
) {
  let viewer: Viewer | undefined
  let waiting = NOTHING
  // A decision makes the reading that was on its way old.
  let policyTurn = 0
  let notasTurn = 0
  const listeners = new Set<() => void>()
  const set = (next: Partial<Waiting>) => {
    const after = { ...waiting, ...next }
    if (JSON.stringify(after) === JSON.stringify(waiting)) return
    waiting = after
    for (const listener of listeners) listener()
  }
  const notasOf = async (body: Body) =>
    ((await request('notas-pendentes', body)) as { choices: PendingNota[] })
      .choices

  async function read() {
    const who = viewer
    if (!who) return
    const { person, alone, choose } = who
    const policy = ++policyTurn
    const notas = ++notasTurn
    const reports = await failureReports(request, person).catch(
      // No connection, or her PIN is due: what was known stays, and the next
      // reading asks again.
      () => undefined,
    )
    if (who !== viewer) return
    const open = reports !== undefined
    if (open && policy === policyTurn) set({ policy: reports?.notice })
    if (!alone) return
    // Only an open profile is chosen: the device would take a locked one out
    // of use.
    // A choice it did not keep leaves the answer below empty, as on Início.
    if (open) await choose().catch(() => undefined)
    if (who !== viewer) return
    // The device could not read its own store: what was known stays.
    const rows = await notasOf({ person }).catch(() => undefined)
    if (who !== viewer || notas !== notasTurn || !rows) return
    // From a locked profile, none is no answer.
    if (open || rows.length) set({ notas: rows })
  }

  return {
    now: () => waiting,
    listen: (listener: () => void) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    /** Who is watching now; none outside a profile. */
    follow(next: Viewer | undefined) {
      const same =
        next?.person === viewer?.person && next?.alone === viewer?.alone
      viewer = next
      if (!same) set(NOTHING)
      void read()
    },
    read,
    /** The strip was on her screen: only then may her reports leave. */
    seen(this: void) {
      const who = viewer
      if (!who || waiting.policy !== 'new') return
      failureReports(request, who.person, { notice: 'shown' }).then(
        () => {
          if (who === viewer && waiting.policy === 'new')
            set({ policy: 'shown' })
        },
        // It is still new: the next time she sees it says so again.
        () => undefined,
      )
    },
    /** "Entendi", or on her way to the switch. */
    close(this: void) {
      if (!viewer) return
      policyTurn++
      set({ policy: undefined })
      failureReports(request, viewer.person, { notice: 'closed' }).catch(
        // Not closed on the site: the strip is back on the next reading.
        () => undefined,
      )
    },
    /** Keeps the Nota of this device (`mine`) or the saved one. */
    async decide(this: void, { id, current }: PendingNota, mine: boolean) {
      const who = viewer
      if (!who) return
      notasTurn++
      const { person } = who
      const rows = await notasOf({ person, id, current, mine }).catch(
        // Nothing was settled: the Nota stays there to be chosen again.
        () => undefined,
      )
      if (rows && who === viewer) set({ notas: rows })
    },
    /** `request` for another page that can settle something: the title's, and
     * the switch of Relatórios de falha. */
    async through(this: void, action: string, body: Body) {
      const answer = await request(action, body)
      if (Object.keys(body).length > 1) void read()
      return answer
    },
  }
}

export type WaitingNotices = ReturnType<typeof waitingNotices>
