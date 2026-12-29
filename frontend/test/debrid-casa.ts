import { expect, vi } from 'vite-plus/test'
import {
  orderHouseholdDebrid,
  setHouseholdPlatformKey,
  setPlatformKey,
} from '@filmes/engine'
import type { Fixture } from '../../packages/engine/test/fixture.ts'
import { asAdmin } from '../../packages/engine/test/data/accounts.ts'
import { tvPairing, tvRequest } from '../src/platform/households'
import { playbackHouseholdsPage } from '../src/platform/operations'
import { pairedDevice, saveDebrid, tvCasa, tvOrigin, tvOwner } from './finder'
import { hashOf, realDebrid, type Listed } from './real-debrid'
import { fakeTorBox, type TorBoxFile } from './torbox'

// Bruno's Casa with Real-Debrid and TorBox, for the tests of plays through both.

const film = { household: tvCasa, film: 'tt9000102', attendees: ['bruno'] }
/** What the players send: one file at a time. */
const stepped = {
  pressed: true,
  waits: true,
  step: true,
  failedFiles: [] as string[],
}

export type Answer = {
  status: number
  url?: string
  error?: string
  fileId?: string
  torrent?: { infoHash: string }
  debridRef?: string
  download?: string
  advance?: {
    fileId: string
    reason: string
    remaining?: number
    next?: number
    links?: string[]
    slow?: true
    unknown?: true
  }
  /** Nobody can tell how the download goes. */
  unknown?: true
  failures?: Record<string, string>
  sourceDetails?: { fileId: string; toFetch?: true }[]
}

export type Service = 'real-debrid' | 'torbox'
/** A file as the addon lists it, and which service has it. */
export type File = TorBoxFile & Listed & { held?: boolean }

/** Bruno's Casa with a key of each service, in the order of `services`. */
export async function debridCasa(
  fixture: Fixture,
  services: Service[],
  files: [string, File][],
  /** Names the keys: the server remembers what each account added. */
  made: string,
) {
  const { api, engine, deviceToken } = await pairedDevice(fixture)
  const keys = {
    'real-debrid': `fake-rd-${made}`,
    torbox: `fake-tb-${made}`,
  }
  for (const service of services)
    await saveDebrid(engine, service, keys[service])
  const box = fakeTorBox(files)
  const toTorBox = fetch
  const rd = realDebrid(files)
  const toRealDebrid = fetch
  vi.stubGlobal('fetch', (input: string, init: RequestInit = {}) => {
    const { host } = new URL(input)
    const real = host === 'api.real-debrid.com' || host === 'cdn.example'
    return (real ? toRealDebrid : toTorBox)(input, init)
  })
  for (const [letter, { held }] of files)
    if (held)
      rd.torrents.set(`KEPT${letter}`, {
        hash: hashOf(letter),
        status: 'downloaded',
        selected: [1],
      })
  const read = async (answer: Response): Promise<Answer> => {
    const body = await answer.text()
    expect(body + JSON.stringify([...answer.headers])).not.toMatch(
      /fake-|SECRET|requestdl|api\.torbox/,
    )
    return {
      status: answer.status,
      ...(body ? (JSON.parse(body) as object) : {}),
    }
  }
  return {
    box,
    rd,
    engine,
    keys,
    /** An admin lets the Casa use a Chave do Finder. */
    lend: async (service: Service = 'real-debrid') => {
      const as = await asAdmin(fixture)
      const lent = `fake-lent-${made}`
      const saved = await engine.run(setPlatformKey({ service, key: lent }), as)
      const allowed = await engine.run(
        setHouseholdPlatformKey({ household: tvCasa, enabled: true }),
        as,
      )
      expect([saved.exitCode, allowed.exitCode]).toEqual([0, 0])
      return lent
    },
    /** What Operações shows of the Chave do Finder of the Casa. */
    opens: async () => {
      const as = await asAdmin(fixture)
      const households = await playbackHouseholdsPage({
        run: (action) => engine.run(action, as),
      })
      return households!.find((c) => c.household === tvCasa)!.platformOpens
    },
    /** Which services were asked for anything by `play`. */
    asking: async (play: () => Promise<Answer>) => {
      rd.keys.clear()
      box.keys.clear()
      const answer = await play()
      return { answer, keys: [...rd.keys, ...box.keys] }
    },
    reorder: (...order: Service[]) =>
      engine.run(orderHouseholdDebrid({ household: tvCasa, services: order }), {
        owner: 'bruno',
      }),
    /** The phone or the TV. */
    device: async (body: object = stepped) =>
      read(await api('resolver', deviceToken, { ...film, ...body })),
    /** Bruno's browser. */
    site: async (
      body: object = stepped,
      action = 'resolver',
      signal?: AbortSignal,
    ) =>
      read(
        await tvRequest(
          new Request(`${tvOrigin}/api/tv/${action}`, {
            method: 'POST',
            headers: { origin: tvOrigin },
            body: JSON.stringify({ ...film, browser: true, ...body }),
            signal,
          }),
          action,
          engine,
          tvPairing(),
          tvOrigin,
          tvOwner,
        ),
      ),
  }
}
