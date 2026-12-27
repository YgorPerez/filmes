// "Só estes" of the audio she accepts (#3937): a play that starts by itself
// looks for her languages one after the other, each the way a language she
// picked in the player is looked for, and nothing else starts.

import { audioOrder } from '@filmes/finder/language-lists'
import { languageBase } from '@filmes/finder/source-details'
import { toCome } from './debrid-playback'

type Body = Record<string, unknown>

const strings = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((one) => typeof one === 'string')

/** Her languages for this title, in order, or the one of them the app is at;
 * undefined when any may start: "Só estes" is off, or she picked the source
 * herself. */
export function acceptedAudio(body: Body) {
  const { acceptedAudio: list, originalAudio, requestedAudio } = body
  const hers = body.manual === true || body.anyAudio === true
  if (!strings(list) || hers || body.refresh === true || body.list === true)
    return undefined
  if (typeof requestedAudio === 'string') return [requestedAudio]
  return audioOrder(
    list.slice(0, 20),
    strings(originalAudio) ? originalAudio : [],
  )
}

/** The answers that say only that this language has nothing to play now. */
const NOTHING = ['no_source', 'preparing', 'file_restricted', 'torrent_only']

/** Files the lists name no language for, that an answer may bring unproven
 * before the next language has its turn. */
const MOST_UNPROVEN = 5

type Answer = {
  error?: unknown
  audio?: unknown
  fileId?: unknown
  remaining?: unknown
  advance?: { remaining?: unknown }
}

const speaks = (audio: unknown, code: string) =>
  strings(audio) &&
  audio.some((tag) => languageBase(tag) === languageBase(code))

/** The answer in one language: undefined with a file that is not proven to
 * have it, which is left out and the language asked again. */
async function inLanguage(
  body: Body,
  code: string,
  play: (body: Body) => Promise<Response>,
) {
  const blocked = strings(body.blocked) ? [...body.blocked] : []
  for (let turn = 0; turn < MOST_UNPROVEN; turn++) {
    const answer = await play({ ...body, requestedAudio: code, blocked })
    const said = (await answer.clone().json()) as Answer
    if (answer.status !== 200 || speaks(said.audio, code))
      return { answer, said }
    if (typeof said.fileId !== 'string') return undefined
    blocked.push(said.fileId)
  }
  return undefined
}

/** Tells the device to go on asking while her other languages are to come: it
 * stops at the last file it is told of. */
function goingOn(answer: Response, said: Answer, languages: number) {
  const more = toCome(languages)
  const { advance, remaining } = said
  if (!more || (!advance && typeof remaining !== 'number')) return answer
  const left = (count: unknown) =>
    (typeof count === 'number' ? count : 0) + more
  const body = advance
    ? { ...said, advance: { ...advance, remaining: left(advance.remaining) } }
    : { ...said, remaining: left(remaining) }
  return Response.json(body, { status: answer.status, headers: answer.headers })
}

/** `play` in the first of her `codes` that has something to play. The file she
 * picked by hand comes back before that, when it speaks one of them. Once she
 * tapped "Assistir em outro idioma", any other plays after them. */
export async function throughAccepted(
  body: Body,
  codes: readonly string[],
  play: (body: Body) => Promise<Response>,
): Promise<Response> {
  const { avoidAudio, preferredFile, pickedFile, expectedFile } = body
  const avoided =
    typeof avoidAudio === 'string' ? languageBase(avoidAudio) : undefined
  const left = codes.filter((code) => languageBase(code) !== avoided)
  const again =
    pickedFile === true && !avoided && !expectedFile && preferredFile
      ? left.map((code) => ({ code, ask: { expectedFile: preferredFile } }))
      : []
  const asks = [...again, ...left.map((code) => ({ code, ask: {} }))]
  let first: Response | undefined
  for (const [i, { code, ask }] of asks.entries()) {
    const found = await inLanguage(
      { ...body, avoidAudio: undefined, ...ask },
      code,
      play,
    )
    if (!found) continue
    const { answer, said } = found
    if (typeof said.error !== 'string' || !NOTHING.includes(said.error))
      return goingOn(answer, said, asks.length - 1 - i + (avoided ? 1 : 0))
    // A file on its way, or a torrent for the app, says more than nothing.
    if (!first || first.status === 404) first = answer
  }
  if (avoided) return play({ ...body, acceptedAudio: undefined })
  return first ?? Response.json({ error: 'no_source' }, { status: 404 })
}
