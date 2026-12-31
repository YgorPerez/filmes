// How a file that the account lacks opens at Real-Debrid.
import { expect, test, vi } from 'vite-plus/test'
import { hashOf, realDebrid } from '../test/real-debrid'
import { debridClient } from './debrid-clients'

const source = { hash: hashOf('a'), index: 0 }

/** Adds the file, and tells the pauses between the looks at it. */
async function added(neverReady?: true, atOnce?: true) {
  const rd = realDebrid([['a', { name: 'Filme Dublado 1080p', neverReady }]])
  const pauses: number[] = []
  const wait = setTimeout
  vi.stubGlobal('setTimeout', (then: () => void, ms?: number) => {
    if (ms === 500) pauses.push(ms)
    return wait(then, ms)
  })
  const client = debridClient({ service: 'real-debrid', key: 'fake-added' })!
  const signal = new AbortController().signal
  const { id } = await client.add(source, signal)
  const ready = client.ready(id, source, signal, { atOnce })
  const looks = () => rd.log.filter((path) => path.startsWith('torrents/info'))
  return { ready, pauses, looks }
}

test('a file that is ready once it is chosen opens with no pause (#5921)', async () => {
  const { ready, pauses, looks } = await added()
  expect((await ready).link).toBeDefined()
  expect(looks()).toHaveLength(2)
  expect(pauses).toEqual([])
})

test('one that is not is still looked at for 2 s', async () => {
  const { ready, pauses, looks } = await added(true)
  await expect(ready).rejects.toMatchObject({ kind: 'file_not_ready' })
  expect(looks()).toHaveLength(6)
  expect(pauses).toHaveLength(4)
})

test('the look with no pause does not settle that the file is being downloaded', async () => {
  const { ready, pauses, looks } = await added(true, true)
  await expect(ready).rejects.toMatchObject({ kind: 'file_not_ready' })
  expect(looks()).toHaveLength(3)
  expect(pauses).toHaveLength(1)
})
