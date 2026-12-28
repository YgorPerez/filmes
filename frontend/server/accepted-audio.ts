// "Só estes" of the audio she accepts (#3937): a play that starts by itself
// looks for her languages one after the other, each the way a language she
// picked in the player is looked for, and nothing else starts.

import { askLanguage } from '@filmes/finder/ask-language'
import { audioOrder } from '@filmes/finder/language-lists'
import { languageBase, type SourceDetail } from '@filmes/finder/source-details'
import { toCome } from './debrid-playback'

type Body = Record<string, unknown>

const strings = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((one) => typeof one === 'string')

/** Her languages for this title, in order, or the one of them the app is at;
 * undefined when any may start: "Só estes" is off, she picked the source
 * herself or asked for another language ("Assistir em outro idioma"). */
export function acceptedAudio(body: Body) {
  const { acceptedAudio: list, originalAudio, requestedAudio } = body
  const hers = body.manual === true || typeof body.avoidAudio === 'string'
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

/** A quality, and then the ones above it, but for the highest. */
const heightsFrom = (picked: number) => [
  picked,
  ...[576, 720, 1080, 1440].filter((height) => height > picked),
]

/** What `play` is asked for, in turn: the file she picked by hand, when it
 * speaks one of her languages; then all of a quality she picked, in any of
 * them, before a lower one (#3652), and those before each higher one, the
 * nearest first (#4669); then each language. */
function asksOf(body: Body, codes: readonly string[]) {
  const { preferredFile, pickedFile, expectedFile, anyAudio } = body
  const inEach = (ask: Body) => codes.map((code) => ({ code, ask }))
  return [
    ...(pickedFile === true && preferredFile && !expectedFile
      ? inEach({ expectedFile: preferredFile })
      : []),
    ...(anyAudio === true && body.exactQuality && !body.resolution
      ? [
          ...inEach({ resolution: body.exactQuality }),
          ...heightsFrom(Number(body.exactQuality)).flatMap((upTo) =>
            inEach({ upTo }),
          ),
        ]
      : []),
    ...inEach({}),
  ]
}

/** `play` in the first of her `codes` that has something to play. */
export async function throughAccepted(
  body: Body,
  codes: readonly string[],
  play: (body: Body) => Promise<Response>,
): Promise<Response> {
  // The page of a TV stops before the files end, and has the question left.
  if (body.askOnly === true)
    return withQuestion(body, codes, nothingLeft(), play)
  const asks = asksOf(body, codes)
  let first: Response | undefined
  for (const [i, { code, ask }] of asks.entries()) {
    const found = await inLanguage({ ...body, ...ask }, code, play)
    if (!found) continue
    const { answer, said } = found
    if (typeof said.error !== 'string' || !NOTHING.includes(said.error))
      return goingOn(answer, said, asks.length - 1 - i)
    // A file on its way, or a torrent for the app, says more than nothing.
    if (!first || first.status === 404) first = answer
  }
  return withQuestion(body, codes, first ?? nothingLeft(), play)
}
const nothingLeft = () => Response.json({ error: 'no_source' }, { status: 404 })

/** No file, or only files that the debrid blocked. */
const LEFT_WITH_NONE = [404, 451]

/** Nothing of hers is left: the answer asks her which other language of the
 * title plays (#3940). */
async function withQuestion(
  body: Body,
  codes: readonly string[],
  answer: Response,
  play: (body: Body) => Promise<Response>,
) {
  // The app at one of her languages has the others to come.
  if (
    !LEFT_WITH_NONE.includes(answer.status) ||
    body.requestedAudio !== undefined
  )
    return answer
  const { originalAudio } = body
  const listed = await play({ ...body, list: true, sources: true })
  if (listed.status !== 200) {
    console.warn('Finder accepted audio: no list', listed.status)
    return answer
  }
  const { sourceDetails = [] } = (await listed.json()) as {
    sourceDetails?: SourceDetail[]
  }
  const gone = new Set(
    [body.failedFiles, body.blocked].flatMap((ids) =>
      strings(ids) ? ids : [],
    ),
  )
  const said = (await answer.json()) as { tried?: number }
  const asks = askLanguage(
    sourceDetails.filter(({ fileId }) => !fileId || !gone.has(fileId)),
    {
      // As she has it: nobody may know which language Original is.
      list: strings(body.acceptedAudio) ? body.acceptedAudio : codes,
      original: strings(originalAudio) ? originalAudio : [],
      episode: body.episodeId !== undefined,
      tried:
        (strings(body.failedFiles) ? body.failedFiles.length : 0) +
        (said.tried ?? 0),
    },
  )
  return Response.json(
    { ...said, asks },
    { status: answer.status, headers: answer.headers },
  )
}
