// The TV's half of the starts on a Chromecast (#4328). The first film of a
// title answers to a wait that began on another device, whose half has the
// intent (`cast-start.ts`). What comes after it, such as the next episode,
// begins on this TV: then both halves are of this clock, and it tells both.
import type {
  StartEvent,
  StartMessage,
  StartReport,
  StartSample,
} from '@filmes/finder/playback-start'
import { startId } from '@filmes/finder/playback-start-report'

/** The title as it came: whose start it is, and when it left there and got
 * here. */
export type Got = { id: string; message: StartMessage }

/** For `playbackStarts`: what opens each start of a title, and what sends it.
 * Without `got`, from a page of before, nobody knows when she asked for the
 * first film: its half goes alone, which is never judged. */
export function receiverStarts(
  got: Got | undefined,
  send: (report: StartReport) => unknown,
) {
  let first = true
  /** The starts that began here. */
  const own = new Set<string>()

  const half = (
    { id, sample }: StartReport,
    from: 'sender' | 'receiver',
    events: readonly StartEvent[],
    message: StartMessage,
  ): StartReport => ({
    id,
    sample,
    mode: 'cast',
    from,
    half: { events, got: [message] },
  })

  return {
    open(sample: StartSample): StartReport {
      const id = (first && got?.id) || startId()
      if (!first) own.add(id)
      const messages = first && got ? { got: [got.message] } : {}
      first = false
      const mine = { events: [], ...messages }
      return { id, sample, mode: 'cast', from: 'receiver', half: mine }
    },
    send(report: StartReport) {
      const events = report.mode === 'cast' ? report.half.events : []
      const intent = events.find(({ type }) => type === 'started')
      if (!own.has(report.id) || !intent) return void send(report)
      const here = { sent: intent.at, received: intent.at }
      void send(half(report, 'sender', [intent], here))
      void send(half(report, 'receiver', events, here))
    },
  }
}
