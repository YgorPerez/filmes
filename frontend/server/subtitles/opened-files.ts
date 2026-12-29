// The files the server opened for a page that cannot read them itself (#5449):
// the TV's browser, the Chromecast and the site (#5487), to which no debrid's
// host lets another site read a file. The server reads by ranges, of the file's
// own host, the two ends for its hash and the index for when its own subtitles
// start: some hundred KB, never the film, and nothing of the viewer's
// connection. The page gets only a name for the file, good for its Casa, and
// says it back.
import { createHash } from 'node:crypto'
import {
  fileReferences,
  type FileReferences,
  type ReadFile,
} from '@filmes/finder/file-lines'
import { fileHash } from '@filmes/finder/subtitles'
import { AnswerError, outsideFailed } from '../outside-failure'
import { fetchPublic } from '../public-fetch'
import type { Teller } from './kept-times'

type Link = {
  url: string
  headers?: Record<string, string>
  /** A debrid of the Casa gave it, and not an addon. */
  ours?: true
}
type Ends = { hash: string; size: number }
type Opened = Link & {
  ends?: Promise<Ends | undefined>
  /** Null when it could not be read now. */
  references?: Promise<FileReferences | null>
}

/** Some hundred plays, each with its files. A server that starts again forgets
 * them, and a page that was playing keeps the subtitle as it is. */
const MOST = 200
const opened = new Map<string, Opened>()

/** For tests. */
export const forgetOpened = () => opened.clear()

/** The page waits 15 s for an answer. */
export const READ_MS = 11_000

/** It says nothing to who lacks the link. */
const nameOf = (household: string, url: string) =>
  createHash('sha256')
    .update(`opened ${household} ${url}`)
    .digest('hex')
    .slice(0, 32)

/** Remembers a link the server gave a page of `household`, and names it. */
export function rememberOpened(household: string, link: Link) {
  const name = nameOf(household, link.url)
  const file = opened.get(name) ?? link
  opened.delete(name)
  opened.set(name, file)
  if (opened.size > MOST) opened.delete(opened.keys().next().value!)
  return name
}

/** `fetch` for the ranges of the file, wherever its host leads. */
function rangesOf({ headers, ours }: Opened, signal: AbortSignal) {
  return async (url: string, range: string) => {
    const { reply } = await fetchPublic(url, {
      method: 'GET',
      headers: { ...headers, Range: range, 'Accept-Encoding': 'identity' },
      signal,
      ours,
    })
    if (reply.status === 206) return reply
    // A host without ranges would send the whole film.
    await reply.body?.cancel()
    throw new AnswerError(reply.status)
  }
}

/** The bytes in [`from`, `to`), and no more than that. */
function reader(file: Opened, signal: AbortSignal): ReadFile {
  const ask = rangesOf(file, signal)
  return async (from, to) => {
    const reply = await ask(file.url, `bytes=${from}-${to - 1}`)
    if (!reply.headers.get('content-range')?.startsWith(`bytes ${from}-`)) {
      await reply.body?.cancel()
      throw new AnswerError('malformed')
    }
    const chunks: Uint8Array[] = []
    let length = 0
    for await (const chunk of reply.body ?? []) {
      chunks.push(chunk)
      length += chunk.length
      if (length >= to - from) break
    }
    return new Uint8Array(Buffer.concat(chunks).subarray(0, to - from))
  }
}

const failed = (what: string) => (error: unknown) => {
  outsideFailed('opened file', what, error)
}

function openedAs(household: string, name: unknown) {
  if (typeof name !== 'string') return undefined
  const file = opened.get(name)
  // A name is good for the Casa it was given to.
  return file && nameOf(household, file.url) === name ? file : undefined
}

/** Whose word is what the server reads of the file: its own for one of a debrid.
 * An addon's host sends the bytes that whoever chose it wants, also those that
 * make another file's hash. */
export const openedTeller = (household: string, name: unknown): Teller =>
  openedAs(household, name)?.ours ? 'server' : { household }

/** The OpenSubtitles hash of the file, by which its subtitles and what was
 * learned of their time are kept; undefined when it is not known soon. */
export async function openedEnds(household: string, name: unknown, ms: number) {
  const file = openedAs(household, name)
  if (!file) return undefined
  const ask = rangesOf(file, AbortSignal.timeout(READ_MS))
  const fetcher = (url: string, { headers }: RequestInit) =>
    ask(url, new Headers(headers).get('range')!)
  file.ends ??= fileHash(file.url, fetcher as typeof fetch).catch((error) => {
    failed('ends')(error)
    file.ends = undefined
    return undefined
  })
  // The subtitles do not wait for a slow host.
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<undefined>((resolve) => {
    timer = setTimeout(() => resolve(undefined), ms)
  })
  return Promise.race([file.ends, late]).finally(() => clearTimeout(timer))
}

/** When the file's own subtitles start, by its index: read once. Null when it
 * could not be read now, and undefined for a file nobody opened. */
export async function openedReferences(household: string, name: unknown) {
  const file = openedAs(household, name)
  if (!file) return undefined
  file.references ??= fileReferences(
    reader(file, AbortSignal.timeout(READ_MS)),
  ).catch((error: unknown) => {
    failed('index')(error)
    file.references = undefined
    return null
  })
  return file.references
}
