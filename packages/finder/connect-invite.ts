import type { TvReply } from './live.ts'

// The code Conectar celular shows on the TV (#3035), apart from how it looks
// (`connect-phone.tsx`): asked for when the TV's connection opens, and again
// only when it expires or is spent. A phone that comes back leaves it alone.

/** The code, with the QR the native side drew of it. `expiresIn` is in
 * seconds. */
export type Invite = { code: string; qr: string; expiresIn: number }

/** The TV's connection, as the native side tells it (`LiveHost.kt`). */
export type ConnectFrame =
  | Pick<Extract<TvReply, { type: 'opened' | 'remotes' }>, 'type' | 'remotes'>
  | Extract<TvReply, { type: 'claimed' }>
  | ({ type: 'invite' } & Invite)
  | { type: 'closed' }

export function connectInvite({
  ask,
  show,
  later,
}: {
  ask: () => void
  /** None while the TV has no connection. */
  show: (invite?: Invite) => void
  /** Runs it later; what it gives back calls it off. */
  later: (run: () => void, ms: number) => () => void
}) {
  let code: string | undefined
  let callOff: (() => void) | undefined
  function stop() {
    callOff?.()
    callOff = undefined
    code = undefined
  }
  return {
    stop,
    receive: (frame: ConnectFrame) => {
      switch (frame.type) {
        case 'opened':
          return ask()
        case 'invite':
          stop()
          code = frame.code
          callOff = later(ask, frame.expiresIn * 1000)
          return show(frame)
        case 'claimed':
          if (frame.code === code) ask()
          return
        case 'closed':
          stop()
          return show(undefined)
      }
    },
  }
}
