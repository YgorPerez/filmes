import { beforeEach, expect, onTestFinished, vi } from 'vite-plus/test'
import {
  setHouseholdPlatformKey,
  setPlatformKey,
  type Engine,
} from '@filmes/engine'
import type { Fixture } from '../../packages/engine/test/fixture.ts'
import { asAdmin } from '../../packages/engine/test/data/accounts.ts'
import { closeCheckEntries } from '../server/check-entries'
import { closeFileTracks } from '../server/file-tracks'
import { forgetKeyFailures } from '../server/key-rests'
import { forgetOutsideFailures } from '../server/outside-failure'
import { tvPairing, tvRequest } from '../src/platform/households'
import { pairedDevice, saveDebrid, tvCasa, tvOrigin, tvOwner } from './finder'
import { fakeTorBox, type TorBoxFile } from './torbox'

// Bruno's Casa playing through TorBox, for the tests of its torrents and of
// its Usenet.

const film = { household: tvCasa, film: 'tt9000102', attendees: ['bruno'] }
/** What the players send: one file at a time. */
export const stepped = {
  pressed: true,
  waits: true,
  step: true,
  failedFiles: [] as string[],
}
export const MINUTE = 60_000
export const later = (ms: number) => vi.setSystemTime(Date.now() + ms)

type Answer = {
  status: number
  url?: string
  error?: string
  debridRef?: string
  download?: string
  advance?: { fileId: string; reason: string }
  sourceDetails?: { fileId: string }[]
  torrent?: { infoHash: string }
}

/** Lends the Casa a Chave do Finder of TorBox. */
async function lendKey(
  { engine, fixture }: { engine: Engine; fixture: Fixture },
  key: string,
) {
  const as = await asAdmin(fixture)
  const saved = await engine.run(setPlatformKey({ service: 'torbox', key }), as)
  const allowed = await engine.run(
    setHouseholdPlatformKey({ household: tvCasa, enabled: true }),
    as,
  )
  if (saved.exitCode !== 0 || allowed.exitCode !== 0) throw new Error('refused')
}

/** What an answer says. None has a key nor the link request, in its body or its
 * headers. */
async function read(answer: Response): Promise<Answer> {
  const body = await answer.text()
  expect(body + JSON.stringify([...answer.headers])).not.toMatch(
    /fake-|SECRET|requestdl|api\.torbox/,
  )
  return {
    status: answer.status,
    ...(body ? (JSON.parse(body) as object) : {}),
  }
}

/** What Bruno's browser sends. */
const siteRequest = (action: string, body: object) =>
  new Request(`${tvOrigin}/api/tv/${action}`, {
    method: 'POST',
    headers: { origin: tvOrigin },
    body: JSON.stringify({
      ...film,
      browser: true,
      independent: true,
      ...body,
    }),
  })

/** Bruno's Casa with TorBox: its own key, or `lent` one of the Finder's. */
async function casaWith(
  key: string,
  fixture: Fixture,
  files: [string, TorBoxFile][],
  lent = false,
) {
  const { api, engine, deviceToken } = await pairedDevice(fixture)
  if (lent) await lendKey({ engine, fixture }, key)
  else await saveDebrid(engine, 'torbox', key)
  const box = fakeTorBox(files)
  return {
    box,
    engine,
    /** The phone or the TV. */
    device: async (body: object = stepped) =>
      read(await api('resolver', deviceToken, { ...film, ...body })),
    /** Bruno's browser. */
    site: async (body: object = stepped, action = 'resolver') =>
      read(
        await tvRequest(
          siteRequest(action, body),
          action,
          engine,
          tvPairing(),
          tvOrigin,
          tvOwner,
        ),
      ),
  }
}

/** Prepares every test of the file: a clock, a key of its own, for the server
 * remembers what it added, and a log that may hold nothing private. */
export function torBoxCasas() {
  const state = { logged: [] as string[], key: '' }
  let made = 0
  beforeEach(() => {
    state.logged = []
    state.key = `fake-key-${++made}`
    forgetKeyFailures()
    forgetOutsideFailures()
    vi.useFakeTimers({ toFake: ['Date'], now: Date.UTC(2026, 10, 20, 12) })
    for (const level of ['log', 'info', 'warn', 'error'] as const)
      vi.spyOn(console, level).mockImplementation((...line: unknown[]) => {
        state.logged.push(line.map(String).join(' '))
      })
    onTestFinished(() => {
      vi.useRealTimers()
      vi.restoreAllMocks()
      closeCheckEntries()
      closeFileTracks()
      const leaked = /fake-|SECRET|requestdl|Filme/
      if (state.logged.some((line) => leaked.test(line)))
        throw new Error(
          'a key, a link request, a message or a title in the log',
        )
    })
  })
  return {
    state,
    casa: (fixture: Fixture, files: [string, TorBoxFile][], lent = false) =>
      casaWith(state.key, fixture, files, lent),
  }
}
