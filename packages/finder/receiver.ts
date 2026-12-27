import type { RememberedRemote, TvAccepts, TvFrame, TvReply } from './live.ts'

// The TV's side of the live connection for a page (#4024): what it hears and
// what it says back, as the app does in Kotlin. It has no DOM, no socket and
// no Cast, so the Cast receiver runs it too.

/** What this receiver does of `TV_ACCEPTS`. Only what is written here. */
const ACCEPTS: TvAccepts[] = []
/** A server that is there answers an `invite` well before. */
const ANSWER_MS = 20_000

export type Invite = { code: string; qrSvg?: string }
export type ReceiverState = {
  /** The server has it as an open TV. */
  open: boolean
  remotes: readonly RememberedRemote[]
  /** The code of Conectar celular to show now. */
  invite?: Invite
}

export function receiver(household: string, now: () => number = Date.now) {
  let state: ReceiverState = { open: false, remotes: [] }
  /** When the code on the screen stops working. */
  let until = 0
  /** When it asked for a code not given yet. */
  let asked: number | undefined
  function ask(): TvFrame[] {
    asked = now()
    return [{ type: 'invite' }]
  }
  const here: TvFrame = { type: 'screen', at: 'app' }
  return {
    state: () => state,
    /** The first word of each connection. */
    hello: (): TvFrame => ({ type: 'open', household, accepts: ACCEPTS }),
    /** What to say back. */
    receive(frame: TvReply): TvFrame[] {
      switch (frame.type) {
        case 'opened':
          state = { open: true, remotes: frame.remotes }
          return [here, ...ask()]
        case 'remotes':
          state = { ...state, remotes: frame.remotes }
          return []
        case 'invite':
          asked = undefined
          until = now() + frame.expiresIn * 1000
          state = {
            ...state,
            invite: { code: frame.code, qrSvg: frame.qrSvg },
          }
          return []
        case 'claimed':
          return frame.code === state.invite?.code ? ask() : []
        case 'title':
          // It has no player yet, and the phone waits for a word.
          return [
            {
              type: 'title',
              controller: frame.controller,
              answer: 'declined',
            },
          ]
        default:
          return []
      }
    },
    /** What to say now and then, so that nothing between the two takes the
     * connection as idle. It also changes a code that ran out. */
    beat: (): TvFrame[] =>
      asked === undefined && now() >= until ? ask() : [here],
    /** Nothing came back in time: the connection is gone, though the browser
     * did not notice, as after the TV slept. */
    silent: () => asked !== undefined && now() - asked >= ANSWER_MS,
    /** The connection ended, and its code with it. */
    closed() {
      asked = undefined
      state = { open: false, remotes: state.remotes }
    },
  }
}
export type Receiver = ReturnType<typeof receiver>
