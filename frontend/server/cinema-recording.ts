// A gravação de cinema (CAM, telesync, telecine) plays only for who picked it
// by hand, even when nothing else is left (#4323, #4331).

import type { SourceDetail } from '@filmes/finder/source-details'
import { playbackFile } from './playback-file'

type Body = Record<string, unknown>

/** Whether a play may open the file: any copy, and a recording only for her own
 * pick, which the title goes back to when she opens it again. One it leaves out joins
 * `recordings`. */
export function mayOpen(
  file: Parameters<typeof playbackFile>[0] & { camera?: true },
  {
    manual,
    handPicked,
    preferredFile,
    recordings,
  }: {
    manual?: boolean
    /** `preferredFile` is the very file she picked: `pickedFile` may be only
     * the language she chose. */
    handPicked?: boolean
    preferredFile?: string
    recordings?: Set<string>
  },
) {
  if (!file.camera || manual === true) return true
  const id = playbackFile(file)
  if (handPicked === true && id === preferredFile) return true
  recordings?.add(id)
  return false
}

type Answer = {
  error?: string
  notAired?: unknown
  advance?: { fileId?: string; reason: string; remaining: number }
}

/** Nothing plays, or only files the debrid blocked. */
const NOTHING_PLAYS = [404, 451]

/** The answer that ends a play: nothing to open, now or after this file. */
const ends = (status: number, { notAired, advance }: Answer) =>
  advance
    ? advance.remaining === 0 && advance.reason !== 'preparing'
    : NOTHING_PLAYS.includes(status) && !notAired

const ids = (value: unknown): unknown[] => (Array.isArray(value) ? value : [])

/** What the play asked of a file besides that it opens: without one that has
 * it, there may be copies left all the same. */
const asksMore = (body: Body) =>
  [
    body.resolution,
    body.quality,
    body.requestedAudio,
    body.avoidAudio,
    body.acceptedAudio,
  ].some(Boolean)

/** `answer`, and with only recordings left, `cameraOnly` and the list to pick
 * one from. A client from before it reads the same failure as ever. */
export async function withRecordings(
  body: Body,
  answer: Response,
  leftOut: ReadonlySet<string>,
  play: (body: Body) => Promise<Response>,
): Promise<Response> {
  if (!leftOut.size) return answer
  if (![202, ...NOTHING_PLAYS].includes(answer.status)) return answer
  const said = (await answer.clone().json()) as Answer
  if (!ends(answer.status, said)) return answer
  const listed = await play({ ...body, list: true, sources: true })
  if (listed.status !== 200) {
    console.warn('Finder cinema recordings: no list', listed.status)
    return answer
  }
  const list = (await listed.json()) as { sourceDetails?: SourceDetail[] }
  const gone = new Set([
    ...ids(body.failedFiles),
    ...ids(body.blocked),
    said.advance?.fileId,
  ])
  const left = (list.sourceDetails ?? []).filter(
    ({ fileId }) => !fileId || !gone.has(fileId),
  )
  if (
    !left.some(({ camera }) => camera) ||
    (asksMore(body) && left.some((d) => !d.camera && !d.unplayable))
  )
    return answer
  return Response.json(
    { ...said, ...list, cameraOnly: true },
    { status: answer.status, headers: answer.headers },
  )
}
