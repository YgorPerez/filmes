// The Link da Casa in the app (#3206, spec #3166, D31), step by step. The
// link goes once to the native side (`HouseholdLink.kt`), which keeps its
// key: no step here has it, so no screen, route or report can.

/** Whose link it is, and what entering does to the Casa this device is in. */
export type LinkInvite = {
  name: string
  /** This device is already in it. */
  here: boolean
  /** Entering takes this device out of another. */
  leaves: boolean
}

/** Why a Link da Casa does not open, on the site too: it is over, too many
 * tries, or no answer. */
export type InviteRefusal = 'closed' | 'busy' | 'failed'
export const inviteRefusal = (status: number): InviteRefusal =>
  status === 429
    ? 'busy'
    : status === 404 || status === 400
      ? 'closed'
      : 'failed'

export type LinkStep =
  | { step: 'reading' }
  | ({ step: 'invite'; busy: boolean } & LinkInvite)
  | { step: 'refused'; why: InviteRefusal }

type Ask = { op: 'abrir'; link?: string } | { op: 'entrar' | 'esquecer' }

export function householdLinkFlow({
  ask,
  show,
}: {
  /** The native `link-da-casa`. */
  ask: (body: Ask) => Promise<unknown>
  show: (step: LinkStep | null) => void
}) {
  let current: LinkStep | null = null
  let turn = 0
  const put = (step: LinkStep | null) => {
    current = step
    show(step)
  }
  /** The answer, or why there is none; undefined once she moved on. */
  async function asked(body: Ask) {
    const mine = ++turn
    const answer = (await ask(body).catch(() => ({ refused: 0 }))) as
      | LinkInvite
      | { refused: number }
    if (mine !== turn) return undefined
    if (!('refused' in answer)) return answer
    put({ step: 'refused', why: inviteRefusal(answer.refused) })
    return undefined
  }
  /** On its way in: nothing takes the screen from the answer. */
  const entering = () => current?.step === 'invite' && current.busy
  async function read(body: Ask) {
    if (entering()) return
    put({ step: 'reading' })
    const casa = await asked(body)
    if (!casa) return
    const { name, here, leaves } = casa
    put({ step: 'invite', name, here, leaves, busy: false })
  }
  return {
    open: (link: string) => read({ op: 'abrir', link }),
    /** After no answer: the device still has the link. */
    again: () => read({ op: 'abrir' }),
    /** Whether this device is in the Casa now. */
    async enter() {
      if (current?.step !== 'invite' || current.busy) return false
      put({ ...current, busy: true })
      if (!(await asked({ op: 'entrar' }))) return false
      put(null)
      return true
    },
    close() {
      if (entering()) return
      turn++
      put(null)
      void ask({ op: 'esquecer' }).catch(() => undefined)
    },
  }
}
