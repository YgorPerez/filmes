import { join } from 'node:path'
import { beforeEach, expect, onTestFinished, test, vi } from 'vite-plus/test'
import { tempFolder } from '../../packages/engine/test/temp-folder.ts'
import { hashOf, realDebrid } from '../test/real-debrid'
import { closeCheckEntries, moment, recordEntry } from './check-entries'
import { debridClient } from './debrid-clients'
import { openToLook, removeAdded, torrentsNow } from './debrid-files'
import { inLook } from './shared-look'

// What looks at the files of one torrent share, and what each has of its own.

let made = 0
beforeEach(() => {
  made++
  closeCheckEntries()
  vi.stubEnv(
    'FILMES_CHECK_ENTRIES',
    join(tempFolder('shared-look'), 'check-entries.sqlite'),
  )
  vi.spyOn(console, 'warn').mockReturnValue(undefined)
  onTestFinished(() => {
    closeCheckEntries()
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
  })
})

/** `placed`: the addon says where in the torrent each file is. */
function account(placed = true) {
  const rd = realDebrid([['a', { language: 'por' }]])
  const client = debridClient({
    service: 'real-debrid',
    key: `fake-shared-${made}`,
  })!
  const signal = new AbortController().signal
  /** A look at the episode `n` of the torrent, in the entry `id` if it is known. */
  const look = (n: number, id?: string) =>
    openToLook(
      client,
      {
        hash: hashOf('a'),
        index: placed ? n - 1 : undefined,
        filename: `a${n}.mkv`,
      },
      id,
      {
        contents: client.contents(signal, new Set(['torrent'] as const)),
        list: () => torrentsNow(client, signal),
      },
      signal,
    )
  return { rd, client, look }
}
const gone = (rd: ReturnType<typeof realDebrid>) =>
  vi.waitFor(() =>
    expect([rd.torrents.size, rd.downloads.size]).toEqual([0, 0]),
  )

test.each([
  ['by their place', true],
  ['by their names alone', false],
])(
  'a look at another episode of a torrent, told %s, has an entry of its own, and one at the same shares it',
  async (_, placed) => {
    const { rd, look } = account(placed)
    const first = await look(1)
    const second = await look(2)
    expect(second.opened.url).toBe('https://cdn.example/a2.mkv')
    expect(rd.torrents.size).toBe(2)
    const again = await look(2)
    expect(again.opened.url).toBe('https://cdn.example/a2.mkv')
    expect(rd.torrents.size).toBe(2)
    first.drop()
    second.drop()
    await vi.waitFor(() => expect(rd.torrents.size).toBe(1))
    again.drop()
    await gone(rd)
  },
)

test('an entry that a look finds in the list, and another added, is not removed under it', async () => {
  const { rd, client, look } = account()
  const entry = { kind: 'torrents', id: 'CHECKED' } as const
  rd.torrents.set(entry.id, {
    hash: hashOf('a'),
    status: 'downloaded',
    selected: [1],
  })
  recordEntry(client.account, entry, moment())
  const found = await look(1, entry.id)
  expect(inLook(client.account, entry)).toBe(true)
  // The check that added it is over, and cleans up.
  await removeAdded(client, entry, AbortSignal.timeout(5000), 'track check')
  expect([...rd.torrents.keys()]).toEqual([entry.id])
  found.drop()
  await gone(rd)
})
