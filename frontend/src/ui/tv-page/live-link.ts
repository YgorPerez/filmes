import type { LIVE_CLOSE, TvFrame, TvReply } from '@filmes/finder/live'
import type { Action, Receiver } from '@filmes/finder/receiver'

// The live connection of the page of a TV's browser (#4024): it comes back
// after a drop, and ends only when the TV left the Casa or another tab has it.
// What is said on it is the receiver's.

// The numbers alone: the file they live in brings the player's words along.
const REVOKED: (typeof LIVE_CLOSE)['revoked'] = 1008
const TAKEN: (typeof LIVE_CLOSE)['taken'] = 4002
const OPEN: (typeof WebSocket)['OPEN'] = 1
const FIRST_WAIT = 3000
const LAST_WAIT = 60_000
/** Under the shortest wait of what is between the two for an idle socket. */
const BEAT_MS = 25_000

type Link = {
  connect: () => WebSocket
  receiver: Receiver
  /** Whether the TV is still in its Casa. The server also closes a socket for
   * other reasons, so it is asked; when it cannot say, it is. */
  stillIn: () => Promise<boolean>
  /** The receiver's state may be another. */
  changed: () => void
  reconnected?: () => void
  /** What the receiver heard is to be done. */
  act: (action: Action) => void
}

/** Follows the connection for as long as there is one to follow. */
export function liveLink({
  connect,
  receiver,
  stillIn,
  changed,
  act,
  reconnected,
}: Link) {
  let socket: WebSocket | undefined
  /** With nobody to hear it, it is not said: the next connection starts from
   * what is so then. */
  function say(frames: TvFrame[]) {
    if (socket?.readyState !== OPEN) return
    for (const frame of frames) socket.send(JSON.stringify(frame))
  }
  const ended = new Promise<'out' | 'taken'>((end) => {
    let beat: ReturnType<typeof setInterval> | undefined
    let wait = FIRST_WAIT

    function open() {
      const next = connect()
      socket = next
      next.onopen = () => {
        say([receiver.hello()])
        beat = setInterval(tick, BEAT_MS)
      }
      next.onmessage = ({ data }) => {
        if (socket !== next) return
        const frame = JSON.parse(String(data)) as TvReply
        if (frame.type === 'opened') wait = FIRST_WAIT
        const step = receiver.receive(frame)
        say(step.say)
        changed()
        if (step.act) act(step.act)
        if (frame.type === 'opened') reconnected?.()
      }
      next.onclose = ({ code }) => {
        if (socket === next) void closed(code)
      }
    }
    function tick() {
      if (!receiver.silent()) return say(receiver.beat())
      const gone = socket
      void closed()
      gone?.close()
    }
    async function closed(code?: number) {
      socket = undefined
      clearInterval(beat)
      receiver.closed()
      changed()
      if (code === TAKEN) return end('taken')
      if (code === REVOKED && !(await stillIn())) return end('out')
      setTimeout(open, wait)
      wait = Math.min(wait * 2, LAST_WAIT)
    }
    open()
  })
  return { ended, say }
}
