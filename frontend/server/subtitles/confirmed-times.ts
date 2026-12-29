// What a player's question about the time of a subtitle leaves for the others
// (#5463): the server's own answer, once it is sure, is kept for the file. The
// manual delay and Desfazer are not in the question, so they are never kept.
import { spans } from './align'
import { fitTimes } from './fit'
import { fileKey, keptSubtitle, type SubtitleQuery } from './index'
import {
  keepByLines,
  keepBySpeech,
  placementOf,
  type Teller,
} from './kept-times'
import { foundUnder, keptServed } from './sync'

type Question = {
  subtitle?: string
  reference?: { starts: number[]; whole: boolean }
  previous?: { ratio: number; offset: number }
  /** Sincronizar de novo, from this moment of the film. */
  from?: number
}

/** The answer to `reference` (file-reference.ts) or to `speech` (local.ts).
 * `confirmed`: the speech settled the time for the whole film (#5438). */
type Answer = {
  answer?: 'fitted' | 'right' | 'unsure'
  alignment: { ratio: number; offset: number } | null
  confirmed?: boolean
}

/** Keeps what `answer` confirmed, for the file of the `query`; nothing when the
 * player does not say which file it is. A failure costs the next one the time,
 * and this one nothing. */
export async function keepConfirmed(
  query: SubtitleQuery,
  question: unknown,
  answer: Answer,
  teller: Teller,
) {
  const file = fileKey(query)
  const { subtitle, reference, previous, from } = question as Question
  if (file === null || !subtitle) return
  // The lines around a moment serve who asked, and say little of the rest.
  if (from !== undefined) return
  try {
    if (reference) {
      if (answer.answer === 'unsure') return
      // By the lines as they were found, whatever moved the ones it has.
      const { starts, whole } = reference
      const found = foundUnder(subtitle)
      return await keepByLines({ file, subtitle: found, starts, whole }, teller)
    }
    if (answer.confirmed)
      await keepHeard(file, subtitle, answer.alignment ?? previous, teller)
  } catch (error) {
    console.error('subtitles: a confirmed time was not kept', error)
  }
}

/** The speech was laid on the lines the player has; the time is kept from
 * those that were found. */
async function keepHeard(
  file: string,
  subtitle: string,
  { ratio, offset }: { ratio: number; offset: number } = {
    ratio: 1,
    offset: 0,
  },
  teller: Teller,
) {
  if (![ratio, offset].every(Number.isFinite)) return
  const id = foundUnder(subtitle)
  const time = { ratio, pieces: [{ from: 0, offset }] }
  if (id === subtitle) return keepBySpeech(file, id, time, teller)
  const [lines, own] = [keptServed(subtitle), keptSubtitle(id)]
  if (lines === null || own === null) return
  const shown = spans(lines).map((l) => ({ start: l.start * ratio + offset }))
  const fit = await fitTimes(shown, spans(own))
  if (fit.answer !== 'unsure') keepBySpeech(file, id, placementOf(fit), teller)
}
