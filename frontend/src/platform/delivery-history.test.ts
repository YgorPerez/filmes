import { rank } from '../../server/sources'
import { deliveryHistory, recordDelivery } from '../../server/delivery-history'
import { expect, test, vi } from 'vite-plus/test'
import { useFixture } from '../../../packages/engine/test/fixture.ts'
import { casa, english, idOf, stepped } from '../../test/slow-file-playback'

test('two independent failures change the next Play, never a single failure or a replayed report', async () => {
  const { device, outcome } = await casa(
    useFixture(),
    { a: english, b: english },
    { services: [] },
  )
  const play = () => device({ ...stepped, torrents: true, audio: 'en' })
  const first = await play()
  expect(first.fileId).toBe(idOf('a'))
  expect(first.deliveryAttempt).toMatch(/^[a-f0-9]{32}$/)
  const stall = (deliveryAttempt?: string) =>
    outcome({ deliveryAttempt, deliveryResult: 'stalled' })
  expect(
    (
      await outcome({
        deliveryAttempt: first.deliveryAttempt,
        deliveryResult: 'failed',
      })
    ).status,
  ).toBe(204)
  await stall(first.deliveryAttempt)
  const again = await play()
  expect(again.fileId).toBe(first.fileId)
  await stall(again.deliveryAttempt)
  expect((await play()).fileId).toBe(idOf('b'))
  expect(
    (
      await device({
        ...stepped,
        torrents: true,
        audio: 'en',
        preferredFile: first.fileId,
      })
    ).fileId,
  ).toBe(idOf('b'))
  expect(
    (
      await device({
        ...stepped,
        torrents: true,
        audio: 'en',
        preferredFile: first.fileId,
        pickedFile: true,
      })
    ).fileId,
  ).toBe(first.fileId)
  vi.advanceTimersByTime(31 * 60_000)
  expect((await play()).fileId).toBe(first.fileId)
})

test('the same host on another link yields only within its profile, provider and route until recovery', () => {
  const profile = { household: 'casa', attendees: ['one'] }
  const history = deliveryHistory(profile, 'app')
  const link = (host: string, provider = 'first', path = 'one') => ({
    hash: host + path,
    addons: [provider],
    resolution: 1080,
    audio: ['en'],
    direct: {
      url: `https://${host}.example/${path}.mp4`,
      showsAddon: () => false,
    },
  })
  const a = link('a')
  const b = link('b')
  const play = (files = [a, b], scope = history) =>
    rank(files, {
      language: 'en',
      debrid: false,
      unreliable: scope.unreliable,
    }).map((s) => s.hash)
  const tell = (result: string) =>
    recordDelivery(history.issue(a, 'link'), result)
  tell('stalled')
  tell('cancelled')
  expect(play()).toEqual([a.hash, b.hash])
  tell('stalled')
  const other = link('a', 'first', 'two')
  expect(play([other, b])).toEqual([b.hash, other.hash])
  expect(play([a])).toEqual([a.hash])
  expect(play([link('a', 'second'), b])[0]).toBe(a.hash)
  expect(
    play([a, b], deliveryHistory({ ...profile, attendees: ['two'] }, 'app'))[0],
  ).toBe(a.hash)
  expect(history.unreliable(a, 'debrid')).toBe(false)
  expect(play([{ ...a, resolution: 2160 }, b])[0]).toBe(a.hash)
  expect(
    rank([a, { ...b, resolution: 720 }], {
      language: 'en',
      debrid: false,
      exactQuality: 1080,
      pickedQuality: true,
      unreliable: history.unreliable,
    })[0]?.hash,
  ).toBe(a.hash)
  tell('completed')
  expect(play()[0]).toBe(a.hash)
})

test('debrid learns a host only from resolution and evicts the oldest penalties', () => {
  const scope = deliveryHistory(
    { household: 'casa', attendees: ['one'] },
    'web',
  )
  const file = { hash: 'a', addons: ['first'] }
  const mark = (hash: string) => {
    const stream = { ...file, hash }
    for (let i = 0; i < 2; i++)
      recordDelivery(
        scope.issue(stream, 'debrid', `https://${hash}.example/play`),
        'stalled',
      )
  }
  mark('a')
  expect(scope.unreliable(file, 'debrid')).toBe(true)
  expect(scope.unreliable({ ...file, hash: 'b' }, 'debrid')).toBe(false)
  for (let i = 0; i < 1024; i++) mark(String(i))
  scope.issue(file, 'debrid', 'https://a.example/play')
  expect(scope.unreliable(file, 'debrid')).toBe(false)
  expect(scope.unreliable({ ...file, hash: '1023' }, 'debrid')).toBe(true)
})
