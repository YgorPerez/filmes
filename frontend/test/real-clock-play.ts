// Plays on the real clock, for the worker of `real-clock-worker.ts` (#6242): a
// play that never waits stops every timer of the process it runs in.
import type { Addon, Stream } from '../server/addons/stremio'
import { DebridFailure, type DebridClient } from '../server/debrid-client'
import { directOrPeerFile } from '../server/debrid-playback'
import { FileTrackChecks } from '../server/debrid-tracks'
import { playbackFile } from '../server/playback-file'
import { resolveAddon } from '../server/real-debrid'
import { audioTrack, matroska, videoTrack } from './matroska'

/** How the server puts the files of a list in order, for who stands in its place. */
export const arrangeOf = () =>
  Object.getOwnPropertyDescriptor(FileTrackChecks.prototype, 'arrange')!
    .value as (this: unknown, files: readonly unknown[]) => never[]

/** What the HD takes to open: more than the 5 s that it has alone. */
const OPENS_MS = 6000
const ADDRESS = 'https://93.184.215.14/'
const CDN = 'https://cdn.example/'
const headerOf = (language: string) =>
  matroska([
    videoTrack('V_MPEG4/ISO/AVC', 1920, 1080),
    audioTrack({ codec: 'A_AAC', language }),
  ])
const HEADER = headerOf('jpn')

const fileOf = (id: string, more: Partial<Stream>): Stream => ({
  hash: id.repeat(40),
  index: 0,
  filename: 'film.mkv',
  audio: ['ja'],
  resolution: 1080,
  seeds: 10,
  addons: ['fake'],
  ...more,
})

/** An HD of the account that opens late, and an HD link that fails. */
async function play(
  name: string,
  width: 1 | 2 | 3 | undefined,
  pends: boolean,
) {
  const entry = { position: 0, link: CDN + 'a.mkv' }
  const client: DebridClient = {
    service: 'torbox',
    account: name,
    kinds: ['torrent'],
    checksCache: true,
    held: async () => new Map([['a'.repeat(40), 'a']]),
    contents: async () => undefined,
    add: async () => ({ id: 'a' }),
    state: async () => ({ isNew: false, file: () => entry }),
    ready: async () => entry,
    open: () =>
      new Promise((resolve) => {
        setTimeout(() => resolve({ url: entry.link, position: 0 }), OPENS_MS)
      }),
    remove: async () => {},
  }
  const addons: Addon[] = [
    { name: name + '-held', streams: async () => [fileOf('a', {})] },
    {
      name: name + '-link',
      // After the HD began to open.
      streams: async () => {
        await new Promise((resolve) => setTimeout(resolve, 300))
        const direct = { url: ADDRESS + 'c.mkv', showsAddon: () => false }
        return [fileOf('c', { direct })]
      },
    },
  ]
  if (pends)
    addons.push({ name: name + '-mute', streams: () => new Promise(() => {}) })
  const found = await resolveAddon(
    { film: 'tt0063350', from: 0 },
    [client],
    {
      language: 'ja',
      original: ['ja'],
      requestedAudio: 'ja',
      play: name,
      links: [],
      ...(width && { preparationWidth: width }),
    },
    async () => null,
    addons,
  )
  return found instanceof Response ? 'refused' : (found.url ?? found.error)
}

/** What each of the plays ended with, all of them on one clock. */
export async function playAll() {
  globalThis.fetch = async (input) =>
    (input instanceof Request ? input.url : input.toString()).startsWith(
      ADDRESS,
    )
      ? new Response(null, { status: 404 })
      : new Response(HEADER, {
          headers: { 'content-type': 'video/x-matroska' },
        })
  const plays = [undefined, 1, 2, 3].flatMap((width) =>
    [true, false].map(async (pends) => {
      const name = `width ${String(width)}, pending ${String(pends)}`
      return [name, await play(name, width as 1, pends)] as const
    }),
  )
  return Object.fromEntries(await Promise.all(plays))
}

const TICK_MS = 300
const later = <A>(answer: A) =>
  new Promise<A>((resolve) => setTimeout(() => resolve(answer), TICK_MS))

/** Two files that an account has, where only the original will do: the first never
 * opens, and the tracks of the second name no language. */
async function playUntold(name: string, step: boolean) {
  const client: DebridClient = {
    service: 'torbox',
    account: name,
    kinds: ['torrent'],
    checksCache: true,
    held: () =>
      later(new Map(['a', 'b'].map((id) => [id.repeat(40), id] as const))),
    contents: async () => undefined,
    add: async ({ hash }) => ({ id: hash[0]! }),
    state: async (id) => ({
      isNew: false,
      file: () => ({ position: 0, link: `${CDN}${name}-${id}.mkv` }),
    }),
    ready: async (id) => ({ position: 0, link: `${CDN}${name}-${id}.mkv` }),
    open: ({ link }, signal) =>
      link!.endsWith('a.mkv')
        ? new Promise((_, reject) => {
            signal.addEventListener('abort', () => reject(signal.reason))
          })
        : later({ url: link!, position: 0 }),
    remove: async () => {},
  }
  const files = ['a', 'b'].map((id) => fileOf(id, { resolution: 720 }))
  const found = await resolveAddon(
    { film: 'tt0063350', from: 0 },
    [client],
    {
      language: 'ja',
      original: ['ja'],
      requestedAudio: 'ja',
      onlyAudio: true,
      verifyOriginal: true,
      step,
      failedFiles: new Set(),
      play: name,
      links: [],
    },
    async () => null,
    [{ name, streams: () => later(files) }],
  ).catch((error: unknown) => ({
    url: undefined,
    error: error instanceof Error ? error.message : 'threw',
  }))
  if (found instanceof Response) return 'refused'
  if ('advance' in found && found.advance) return found.advance.reason
  return found.url ?? found.error
}

/** What those plays ended with. With `disagrees`, who opens a file refuses each that
 * the order of the files left in: a mistake that no play may go round on. */
export async function playUnread(disagrees: boolean) {
  globalThis.fetch = async () =>
    new Response(headerOf('und'), {
      headers: { 'content-type': 'video/x-matroska' },
    })
  const said = new Set<string>()
  if (disagrees) {
    console.error = (...words) => void said.add(words.join(' '))
    let isArranging = false
    const arrange = arrangeOf()
    FileTrackChecks.prototype.leftOut = () => !isArranging
    FileTrackChecks.prototype.arrange = function (files) {
      isArranging = true
      try {
        return arrange.call(this, files)
      } finally {
        isArranging = false
      }
    }
  }
  const plays = [true, false].map(async (step) => {
    const name = `${disagrees ? 'refused' : 'unread'}, step ${String(step)}`
    return [name, await playUntold(name, step)] as const
  })
  const ends = Object.fromEntries(await Promise.all(plays))
  return { ends, said: [...said] }
}

const SERIES = { film: 'tt7441658', season: 5, episode: 13, from: 0 }
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/** An episode with two numberings, where she goes back to a torrent that no account
 * has. A link that is slow to answer goes first, and the last addon of the other
 * numbering is still to come. `says` is what the account takes to tell what it has. */
async function playPicked(name: string, says: number) {
  let asked = 0
  const client: DebridClient = {
    service: 'torbox',
    account: name,
    kinds: ['torrent'],
    checksCache: true,
    held: async () => {
      asked++
      if (says) await wait(says)
      return new Map()
    },
    contents: async () => undefined,
    add: () => Promise.reject(new DebridFailure('file_not_ready')),
    state: () => Promise.reject(new DebridFailure('file_not_found')),
    ready: () => Promise.reject(new DebridFailure('file_not_found')),
    open: () => Promise.reject(new DebridFailure('file_not_found')),
    remove: async () => {},
  }
  const direct = { url: `${ADDRESS}${name}.mkv`, showsAddon: () => false }
  const link = fileOf('c', { filename: 'Black.Clover.S05E13.mkv', direct })
  const torrent = fileOf('d', { filename: 'Black Clover 183.mkv' })
  /** What an addon lists under each numbering, and when. */
  const addon = (
    index: number,
    canonical: readonly [number, Stream[]],
    other: readonly [number, Stream[]],
  ): Addon => ({
    name: `${name}-${String(index)}`,
    streams: async ({ season }) => {
      const [ms, files] = season === SERIES.season ? canonical : other
      await wait(ms)
      return files
    },
  })
  const found = await resolveAddon(
    SERIES,
    [client],
    {
      language: 'ja',
      original: ['ja'],
      requestedAudio: 'ja',
      onlyAudio: true,
      verifyOriginal: true,
      play: name,
      links: [],
      pickedFile: true,
      preferredFile: playbackFile(torrent),
    },
    async () => null,
    [
      addon(1, [200, [link]], [1500, [torrent]]),
      addon(2, [4000, []], [8000, []]),
    ],
  ).catch(() => undefined)
  const isOver = found !== undefined
  return { isOver, asked }
}

/** What those plays ended with, and how many times each asked its account. */
export async function playPickedAgain() {
  globalThis.fetch = async (input, init) => {
    if (init?.method === 'HEAD') await wait(2000)
    const url = input instanceof Request ? input.url : input.toString()
    return url.startsWith(ADDRESS)
      ? new Response(null, { status: 404 })
      : new Response(HEADER)
  }
  const plays = [0, 250].map(async (says) => {
    const name = `says in ${String(says)}`
    return [name, await playPicked(name.replaceAll(' ', '-'), says)] as const
  })
  return Object.fromEntries(await Promise.all(plays))
}

/** A low link of a home with no account. The other numbering of the episode is asked
 * for, and `answers` with nothing or fails; the home gives the same answer to who asks
 * again. */
async function playLow(name: string, width: 1 | 2 | 3, answers: boolean) {
  const direct = { url: `${ADDRESS}low.mkv`, showsAddon: () => false }
  const low = { ...fileOf('e', { resolution: 720, direct }), next: 1 }
  let asked = 0
  let isLeft = true
  const other = Promise.withResolvers<[] | undefined>()
  const { linked } = await directOrPeerFile(
    [low],
    {
      language: 'ja',
      original: ['ja'],
      play: name,
      links: [],
      preparationWidth: width,
    },
    {
      opensAt: 1080,
      more: (isCold) => {
        if (!isCold || !isLeft) return undefined
        if (!asked++)
          void wait(TICK_MS).then(() => {
            isLeft = !answers
            other.resolve(answers ? [] : undefined)
          })
        return other.promise
      },
    },
  )
  return { file: linked?.link.url, asked }
}

/** What those plays ended with, and how many times each asked. */
export async function playLinks() {
  globalThis.fetch = async () =>
    new Response(HEADER, { headers: { 'content-type': 'video/x-matroska' } })
  const plays = ([1, 2, 3] as const).flatMap((width) =>
    [true, false].map(async (answers) => {
      const name = `width ${String(width)}, answers ${String(answers)}`
      return [name, await playLow(name, width, answers)] as const
    }),
  )
  return Object.fromEntries(await Promise.all(plays))
}
