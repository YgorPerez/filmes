// The TV's half of the starts on a Chromecast (#4328). The first film of a
// title answers to a wait that began on another device, whose half has the
// intent (`cast-start.ts`). What comes after it, such as the next episode,
// begins on this TV: then both halves are of this clock, and it tells both.
import { playbackStarts } from '@filmes/finder/playback-start-gather'
import type {
  StartEvent,
  StartMessage,
  StartReport,
  StartSample,
} from '@filmes/finder/playback-start'
import { type SendStart, startId } from '@filmes/finder/playback-start-report'

/** The title as it came: whose start it is, and when it left there and got
 * here. */
export type Got = { id: string; message: StartMessage }

/** What measures the starts of one title, from when it opens to its end.
 * Without `got`, from a page of before, nobody knows when she asked for the
 * first film: its half goes alone, which is never judged. */
export function receiverStarts(
  got: Got | undefined,
  send: SendStart,
  advanced?: (code: string) => void,
) {
  let first = true
  /** The starts that began here. */
  const own = new Set<string>()

  const half = (
    { id, sample, version }: StartReport,
    from: 'sender' | 'receiver',
    events: readonly StartEvent[],
    message: StartMessage,
  ): StartReport => ({
    id,
    sample,
    ...(version && { version }),
    mode: 'cast',
    from,
    half: { events, got: [message] },
  })

  return playbackStarts(
    (asked: StartSample): StartReport => {
      // A browser a test drives is no real start.
      const sample = navigator.webdriver ? 'controlled' : asked
      const id = (first && got?.id) || startId()
      if (!first) {
        own.add(id)
        advanced?.(id)
      }
      const messages = first && got ? { got: [got.message] } : {}
      first = false
      const mine = { events: [], ...messages }
      return { id, sample, mode: 'cast', from: 'receiver', half: mine }
    },
    async (report) => {
      const events = report.mode === 'cast' ? report.half.events : []
      const intent = events.find(({ type }) => type === 'started')
      if (!own.has(report.id) || !intent) return send(report)
      const here = { sent: intent.at, received: intent.at }
      const both = await Promise.all([
        send({
          ...half(report, 'sender', [intent], here),
          ...(report.timeline && {
            timeline: {
              day: report.timeline.day,
              entries: [{ ...intent, at: 0, order: 1 }],
            },
          }),
        }),
        send({
          ...half(report, 'receiver', events, here),
          ...(report.timeline && { timeline: report.timeline }),
        }),
      ])
      return !both.includes(false)
    },
  )
}
