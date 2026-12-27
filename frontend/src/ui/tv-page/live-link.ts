import type { LIVE_CLOSE, TvFrame, TvReply } from '@filmes/finder/live'
import type { Receiver } from '@filmes/finder/receiver'

// The live connection of the page of a TV's browser (#4024): it comes back
// after a drop, and ends only when the TV left the Casa or another tab has it.
// What is said on it is the receiver's.

// The numbers alone: the file they live in brings the player's words along.
const REVOKED: (typeof LIVE_CLOSE)['revoked'] = 1008
const TAKEN: (typeof LIVE_CLOSE)['taken'] = 4002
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
}

/** Follows the connection for as long as there is one to follow. */
export const liveLink = ({ connect, receiver, stillIn, changed }: Link) =>
  new Promise<'out' | 'taken'>((end) => {
    let socket: WebSocket | undefined
    let beat: ReturnType<typeof setInterval> | undefined
    let wait = FIRST_WAIT

    function say(frames: TvFrame[]) {
      for (const frame of frames) socket?.send(JSON.stringify(frame))
    }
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
        say(receiver.receive(frame))
        changed()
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
