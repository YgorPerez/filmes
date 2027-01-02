// "Só estes" of the audio she accepts (#3937): a play that starts by itself
// looks for her languages one after the other, each the way a language she
// picked in the player is looked for, and nothing else starts.

import { askLanguage, converterNote } from '@filmes/finder/ask-language'
import { audioOrder, onlyOriginal } from '@filmes/finder/language-lists'
import { languageBase, type SourceDetail } from '@filmes/finder/source-details'
import type { converterDiagnosis } from './converter-state'
import { toCome } from './debrid-playback'
import type { Capabilities } from './sources'
import { MOST_UNSTATED_FILES } from './unstated-search'

type Body = Record<string, unknown>

const strings = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((one) => typeof one === 'string')

export function originalOnly(body: Body) {
  const list = body.acceptedAudio
  return (
    strings(list) &&
    onlyOriginal(list) &&
    body.manual !== true &&
    body.avoidAudio === undefined
  )
}

/** Only a device that holds playback until its track selection is confirmed
 * can inspect a shared file. Its replacement requests exclude previous files. */
export function inspectsShared(body: Body) {
  return (
    originalOnly(body) &&
    body.verifiesOriginal === true &&
    body.torrents === true &&
    strings(body.originalAudio) &&
    body.originalAudio.length > 0 &&
    strings(body.failedFiles) &&
    body.failedFiles.length < MOST_UNSTATED_FILES
  )
}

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
const NOTHING = ['no_source', 'file_restricted', 'torrent_only']

/** Files the lists name no language for, that an answer may bring unproven
 * before the next language has its turn. */
const MOST_UNPROVEN = 5

type Answer = {
  error?: unknown
  /** The time ended with files of this language still to try. */
  left?: unknown
  torrent?: unknown
  audio?: unknown
  fileId?: unknown
  /** How many files did not open; none when there was none to try. */
  tried?: unknown
  remaining?: unknown
  advance?: { remaining?: unknown; reason?: unknown }
}

const speaks = (audio: unknown, code: string) =>
  strings(audio) &&
  audio.some((tag) => languageBase(tag) === languageBase(code))

/** A press covers one file (#4669): what comes after it is asked for by the play. */
const goesOnByItself = ({ pressed, ...body }: Body): Body =>
  pressed === true ? body : { ...body, pressed }

const needsInspection = (body: Body, said: Answer) =>
  inspectsShared(body) &&
  said.torrent !== undefined &&
  strings(said.audio) &&
  !said.audio.length

/** The answer in one language: undefined with a file that is not proven to
 * have it, which is left out and the language asked again. */
async function inLanguage(
  body: Body,
  code: string,
  play: (body: Body) => Promise<Response>,
  /** Another language has its turn after this one. */
  othersLeft: boolean,
) {
  const blocked = strings(body.blocked) ? [...body.blocked] : []
  for (let turn = 0; turn < MOST_UNPROVEN; turn++) {
    const answer = await play({
      ...(turn ? goesOnByItself(body) : body),
      requestedAudio: code,
      blocked,
      othersLeft,
    })
    const said = (await answer.clone().json()) as Answer
    if (
      answer.status !== 200 ||
      needsInspection(body, said) ||
      speaks(said.audio, code)
    )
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
  // It waits for the file that the debrid downloads in this one (#4669).
  if (advance?.reason === 'preparing' && advance.remaining === 0) return answer
  if (!more || (!advance && typeof remaining !== 'number')) return answer
  const left = (count: unknown) =>
    (typeof count === 'number' ? count : 0) + more
  const body = advance
    ? { ...said, advance: { ...advance, remaining: left(advance.remaining) } }
    : { ...said, remaining: left(remaining) }
  return Response.json(body, { status: answer.status, headers: answer.headers })
}

/** What `play` is asked for, in turn: the file she picked by hand, when it
 * speaks one of her languages; then each language, with all of its qualities
 * before the next one, as "sempre priorize o audio" says (#4669). */
function asksOf(body: Body, codes: readonly string[]) {
  const { preferredFile, pickedFile, expectedFile } = body
  const inEach = (ask: Body) => codes.map((code) => ({ code, ask }))
  return [
    ...(pickedFile === true && preferredFile && !expectedFile
      ? // It is downloaded only once nothing else of hers is ready.
        inEach({ expectedFile: preferredFile, onlyReady: true })
      : []),
    ...inEach({}),
  ]
}

/** Play in the first accepted language with a file. At the Cast limit,
 * unrestricted audio needs only a refusal for the converter diagnosis. */
export async function throughAccepted(
  body: Body,
  capabilities: Capabilities | undefined,
  play: (body: Body) => Promise<Response>,
  diagnosis: typeof converterDiagnosis,
): Promise<Response> {
  const codes = acceptedAudio(body)
  if (!codes)
    return body.askOnly === true && capabilities?.cast
      ? nothingLeft()
      : play(body)
  // The page of a TV stops before the files end, and has the question left.
  if (body.askOnly === true)
    return withQuestion(body, codes, nothingLeft(), play, diagnosis)
  const asks = asksOf(body, codes)
  let first: Response | undefined
  let asking = body
  for (const [i, { code, ask }] of asks.entries()) {
    const left = asks.length - 1 - i
    const found = await inLanguage({ ...asking, ...ask }, code, play, left > 0)
    if (!found || found.said.tried) asking = goesOnByItself(asking)
    if (!found) continue
    const { answer, said } = found
    // In a quality she picked, no other language has its turn before all of
    // these did: the next request goes on with them.
    if (
      said.left === true ||
      typeof said.error !== 'string' ||
      !NOTHING.includes(said.error)
    )
      return goingOn(answer, said, left)
    // A file on its way, or a torrent for the app, says more than nothing.
    if (!first || first.status === 404) first = answer
  }
  return withQuestion(body, codes, first ?? nothingLeft(), play, diagnosis)
}
const nothingLeft = () => Response.json({ error: 'no_source' }, { status: 404 })

/** No file, or only files that the debrid blocked. */
const LEFT_WITH_NONE = [404, 451]

function remainingSources(body: Body, sources: readonly SourceDetail[]) {
  const gone = new Set(
    [body.failedFiles, body.blocked].flatMap((ids) =>
      strings(ids) ? ids : [],
    ),
  )
  // A recording plays only when she picks it (#4331).
  return sources.filter(
    ({ fileId, camera }) => !camera && (!fileId || !gone.has(fileId)),
  )
}

function sourceFailure(
  status: number,
  failedFiles: unknown,
  triedHere: number,
  diagnosis: typeof converterDiagnosis,
) {
  if (status === 451) return { restricted: true }
  const tried = (strings(failedFiles) ? failedFiles.length : 0) + triedHere
  return { tried, converter: tried > 0 ? diagnosis() : undefined }
}

/** Nothing of hers is left: the answer asks her which other language of the
 * title plays (#3940). */
async function withQuestion(
  body: Body,
  codes: readonly string[],
  answer: Response,
  play: (body: Body) => Promise<Response>,
  diagnosis: typeof converterDiagnosis,
) {
  // The app at one of her languages has the others to come.
  if (
    originalOnly(body) ||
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
  const said = (await answer.json()) as { tried?: number }
  const asks = askLanguage(remainingSources(body, sourceDetails), {
    // As she has it: nobody may know which language Original is.
    list: strings(body.acceptedAudio) ? body.acceptedAudio : codes,
    original: strings(originalAudio) ? originalAudio : [],
    episode: body.episodeId !== undefined,
    ...sourceFailure(
      answer.status,
      body.failedFiles,
      said.tried ?? 0,
      diagnosis,
    ),
  })
  return Response.json(
    { ...said, asks },
    { status: answer.status, headers: answer.headers },
  )
}

/** Without a language question Cast still needs the verdict. Only the receiver
 * knows whether it actually tried conversion before running out of files. */
export async function withCastDiagnosis(
  answer: Response,
  capabilities: Capabilities | undefined,
  diagnosis: typeof converterDiagnosis,
) {
  if (!capabilities?.cast || answer.status !== 404) return answer
  const verdict = diagnosis()
  if (!verdict || verdict === 'up') return answer
  const said = (await answer.json()) as { error?: string; asks?: unknown }
  const conversionMessage =
    said.error === 'no_source' && !said.asks
      ? converterNote[verdict].trim()
      : undefined
  return Response.json(
    { ...said, conversionMessage },
    { status: answer.status, headers: answer.headers },
  )
}
