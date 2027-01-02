// Plays on the real clock, for the worker of `real-clock-worker.ts` (#6242): a
// play that never waits stops every timer of the process it runs in.
import type { Addon, Stream } from '../server/addons/stremio'
import type { DebridClient } from '../server/debrid-client'
import { FileTrackChecks } from '../server/debrid-tracks'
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
