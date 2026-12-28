import { reportFailure } from './failure-report.ts'
import { MOTOR_PORT } from './local-service.ts'
import type { NearTrouble, WholeTvFrame } from './whole-tv.ts'

// The Motor do filmes opens Finder on a TV for the site on a computer (#4937,
// packages/pc-service/tvs.go), as the app's native side does on a phone:
// `open-tv.ts` asks both the same, and hears the same frames. One stream of the
// Motor for as long as the page needs it; what is asked goes beside it.

const TVS = `http://127.0.0.1:${MOTOR_PORT}/filmes`

/** What ends something, and is no reason to connect. */
const ENDS = new Set(['cancel'])

export function motorTvs(
  /** For the marks of where the TVs are (`near` of `RemoteTv`). */
  household: string,
  receive: (frame: WholeTvFrame) => void,
  {
    met,
    fetcher = fetch,
  }: {
    /** This browser found the Motor before. The loopback is not touched
     * otherwise: Chrome would ask her first. */
    met: () => boolean
    fetcher?: typeof fetch
  },
) {
  type Line = {
    stop: AbortController
    session?: string
    waiting: object[]
    /** One ask at a time: a `cancel` never passes the search after it. */
    asking: Promise<void>
  }
  let line: Line | undefined

  const trouble = (trouble: NearTrouble) =>
    receive({ type: 'nearby', tvs: [], trouble })

  /** Of this line only: one she left says nothing more. */
  function end(mine: Line, why: NearTrouble) {
    if (line !== mine) return
    line = undefined
    mine.stop.abort()
    trouble(why)
  }

  /** It answered, and not as the Motor does: the list says it stopped. */
  function refused(mine: Line, step: string, status: number) {
    if (line !== mine) return
    reportFailure({
      operation: 'action',
      code: `refused_${status}`,
      steps: [{ step, ago: 0, status }],
    })
    end(mine, 'no-motor')
  }

  async function post(mine: Line, body: object) {
    try {
      const { ok, status } = await fetcher(TVS + '/tvs', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ...body, session: mine.session }),
        signal: mine.stop.signal,
      })
      if (!ok) refused(mine, 'motor_ask', status)
    } catch {
      // It closed between two asks, which is what the list then says.
      end(mine, 'no-motor')
    }
  }

  function queue(mine: Line, body: object) {
    mine.asking = mine.asking.then(() => post(mine, body))
  }

  function hear(mine: Line, text: string) {
    const frame = JSON.parse(text) as
      | WholeTvFrame
      | { type: 'session'; session: string }
    if (frame.type !== 'session') return receive(frame)
    mine.session = frame.session
    for (const body of mine.waiting.splice(0)) queue(mine, body)
  }

  async function follow(mine: Line) {
    const { signal } = mine.stop
    try {
      const status = await fetcher(TVS, { signal, cache: 'no-store' })
      const { tvs } = (await status.json()) as { tvs?: unknown }
      if (tvs !== true) return end(mine, 'old-motor')
      const stream = await fetcher(TVS + '/tvs', { signal, cache: 'no-store' })
      const { ok, body } = stream
      if (!ok || !body) return refused(mine, 'motor_tvs', stream.status)
      const lines = body.pipeThrough(new TextDecoderStream()).getReader()
      let rest = ''
      for (;;) {
        const { done, value } = await lines.read()
        if (done || line !== mine) break
        const whole = (rest + value).split('\n')
        rest = whole.pop() ?? ''
        for (const text of whole) if (text) hear(mine, text)
      }
    } catch {
      // Closed, or refused by her in Chrome's question: the list says that the
      // Motor did not answer, and the open TVs and the Chromecast stay in it.
    }
    end(mine, 'no-motor')
  }

  return {
    /** As the native side's: `search`, `pair`, `code`, `launch`, `tie`,
     * `forget` and `cancel`; `setups` only listens. */
    act(action: string, body: object) {
      if (!line && ENDS.has(action)) return
      if (!met()) return trouble('get-motor')
      if (!line) {
        line = {
          stop: new AbortController(),
          waiting: [],
          asking: Promise.resolve(),
        }
        void follow(line)
      }
      // The connection says the setups by itself.
      if (action === 'setups') return
      const ask = {
        ...body,
        ...(action === 'search' && { household }),
        do: action,
      }
      if (line.session === undefined) line.waiting.push(ask)
      else queue(line, ask)
    },
    /** What was asked still gets there: a TV that just opened is tied, or
     * forgotten, as the page goes on. */
    close() {
      const old = line
      line = undefined
      if (old) void old.asking.then(() => old.stop.abort())
    },
  }
}
