import { beforeEach, onTestFinished, vi } from 'vite-plus/test'
import { type Fixture } from '../../packages/engine/test/fixture.ts'
import { closeCheckEntries } from '../server/check-entries'
import { closeFileTracks } from '../server/file-tracks'
import { forgetKeyFailures } from '../server/key-rests'
import { forgetOutsideFailures } from '../server/outside-failure'
import { playbackFile } from '../server/playback-file'
import { forgetPreparations } from '../server/preparation'
import { debridCasa, type Answer, type File, type Service } from './debrid-casa'
import type { Preparation } from './preparation'
import { fileSources } from '../src/ui/tv-page/sources'
import type { Preparing } from '@filmes/finder/preparation-words'
import type { SourceDetail } from '@filmes/finder/source-details'
import { hashOf } from './real-debrid'

// A file that the debrid has to download, in the language she asks for (#4669):
// it comes after what is ready in that language, and before any other one.

export const idOf = (letter: string) =>
  playbackFile({ hash: hashOf(letter), index: 0 })
export const urlOf = (letter: string) => `https://cdn.example/${letter}/film/0`
/** What the app and the page of a computer ask, and what a TV's page and Cast
 * do, which have no steps. */
const NEW = { audio: 'pt-BR', waits: true }
export const STEPPED = { ...NEW, step: true, failedFiles: [] as string[] }
export const PLAIN = { ...NEW, failedFiles: [] as string[] }
export const without = (...letters: string[]) => ({
  ...STEPPED,
  failedFiles: letters.map(idOf),
})
export const preparing = (letter: string) => ({
  status: 202,
  advance: { fileId: idOf(letter), reason: 'preparing', remaining: 0 },
})
export const PREPARING = { status: 409, error: 'preparing' }

const file =
  (words: string) =>
  (height: number, more: File = {}): File => ({
    name: `${words} ${height}p`,
    filename: `${height}p.mkv`,
    ...more,
  })
export const pt = file('Filme Dublado')
export const en = file('Film English')
export const ready = { cached: true }

export const sequence = { made: 0 }
beforeEach(() => {
  sequence.made++
  const logged: string[] = []
  forgetKeyFailures()
  forgetOutsideFailures()
  forgetPreparations()
  vi.useFakeTimers({ toFake: ['Date'], now: Date.UTC(2026, 10, 20, 12) })
  for (const level of ['log', 'info', 'warn', 'error'] as const)
    vi.spyOn(console, level).mockImplementation((...line: unknown[]) => {
      logged.push(line.map(String).join(' '))
    })
  onTestFinished(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
    closeCheckEntries()
    closeFileTracks()
    if (logged.some((line) => /fake-|SECRET|Film/.test(line)))
      throw new Error('a key, a title or a message in the log')
  })
})
export const casa = (
  fixture: Fixture,
  files: Record<string, File>,
  services: Service[] = ['torbox'],
) =>
  debridCasa(
    fixture,
    services,
    Object.entries(files),
    `preparing-${sequence.made}`,
  )

export const LOOK_MS = 10_000
export type Device = (body: object) => Promise<Answer>
/** Looks every 10 s, as a player that waits, until the answer is another one. */
export async function pollPreparation(
  device: Device,
  body: object,
  most = 400,
) {
  for (let look = 0; look < most; look++) {
    const answer = await device(body)
    const waits =
      answer.error === 'preparing' || answer.advance?.reason === 'preparing'
    const unknown = answer.unknown ?? answer.advance?.unknown
    if (!waits || unknown) return { ms: look * LOOK_MS, unknown, ...answer }
    vi.setSystemTime(Date.now() + LOOK_MS)
  }
  throw new Error('it never ends')
}

/** Portuguese to download and English ready, through each service. */
export const downloads = async (fixture: Fixture, service: Service) => {
  const { box, rd, device } = await casa(
    fixture,
    {
      a: en(1080, { ...ready, held: true }),
      b: pt(1080, { neverReady: true }),
    },
    [service],
  )
  const debrid = service === 'torbox' ? box : rd
  return {
    device: device as Device,
    prepares: (step: Preparation) => debrid.prepares('b', step),
    hooks: debrid.hooks,
    looks: service === 'torbox' ? 'torrents/myitem' : 'torrents/info/T1',
    urls: (letter: string) =>
      service === 'torbox'
        ? urlOf(letter)
        : `https://cdn.example/${letter}1.mkv`,
  }
}
export const SERVICES: Service[] = ['torbox', 'real-debrid']

export const APART_MS = 70_000

/** What a TV's page and Cast send, by their own code, to this server: the looks at
 * the next file of the list, or at the one that she picked. */
export function tvFiles(device: Device, play: string) {
  /** Whether the next one never gets here, or its answer never gets back. */
  let loses: 'the look' | 'its answer' | undefined
  const ask = async (_: string, body: object) => {
    // As JSON takes it over: a field that is undefined is not there.
    const sent = (await Response.json(body).json()) as object
    const lost = loses
    loses = undefined
    if (lost === 'the look') return null
    const { status, ...said } = await device(sent)
    return lost ? null : { status, body: said }
  }
  const files = fileSources(ask, { audio: 'pt-BR', pressed: true, play })
  const said = (look: Preparing | undefined) =>
    look && (look.unknown ? 'asked' : look.unsure ? 'unsure' : 'waits')
  const picks = { next: 2, fileId: idOf('b') } as SourceDetail
  return {
    lose: (what: NonNullable<typeof loses>) => void (loses = what),
    list: {
      async look() {
        const next = await files.next()
        return said('error' in next ? next.preparing : undefined)
      },
      again: () => files.again!(),
    },
    // Each press is a pick of its own.
    pick: (() => {
      let press = new AbortController()
      return {
        async look() {
          await files.pick(picks, undefined, press, true)
          return said(files.look!())
        },
        again: () => void (press = new AbortController()),
      }
    })(),
  }
}
