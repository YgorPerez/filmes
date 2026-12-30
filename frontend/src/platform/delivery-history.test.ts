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
  const history = deliveryHistory(profile, 'app-phone')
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
    play(
      [a, b],
      deliveryHistory({ ...profile, attendees: ['two'] }, 'app-phone'),
    )[0],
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
  const relay = {
    language: 'en',
    debrid: false,
    deliveryPath: 'proxy',
    capabilities: { linkHeaders: true },
    unreliable: history.unreliable,
  } as const
  for (let i = 0; i < 2; i++)
    recordDelivery(history.issue(a, 'link'), 'failed', 'proxy')
  expect(rank([a, b], relay)[0]?.hash).toBe(b.hash)
  expect(play()[0]).toBe(a.hash)
  const signed = { ...a, direct: { ...a.direct, headers: { Referer: 'test' } } }
  const signedB = {
    ...b,
    direct: { ...b.direct, headers: signed.direct.headers },
  }
  expect(rank([signed, signedB], relay)[0]?.hash).toBe(a.hash)
  const playlist = {
    ...a,
    direct: { ...a.direct, url: 'https://a.example/live.M3U8?id=1' },
  }
  expect(rank([playlist, b], relay)[0]?.hash).toBe(a.hash)
})

test('debrid learns a host only from resolution and evicts the oldest penalties', () => {
  const scope = deliveryHistory(
    { household: 'casa', attendees: ['one'] },
    'web-tv',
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

test('converter failures never demote direct or proxy playback of the same file', () => {
  const history = deliveryHistory(
    { household: 'paths', attendees: ['one'] },
    'web-tv',
  )
  const file = { hash: 'a', addons: ['first'] }
  const { unreliable } = history
  for (let i = 0; i < 2; i++)
    recordDelivery(
      history.issue(file, 'debrid', 'https://cdn.example/play', 'service'),
      'failed',
      'conversion',
    )
  expect(unreliable(file, 'debrid', 'conversion', 'service')).toBe(true)
  expect(unreliable(file, 'debrid', 'direct', 'service')).toBe(false)
  expect(unreliable(file, 'debrid', 'proxy', 'service')).toBe(false)
  expect(unreliable(file, 'debrid', 'conversion', 'another')).toBe(false)
})

test('a delivery rate belongs to one resolved file and host until it expires', () => {
  vi.useFakeTimers()
  try {
    const profile = { household: 'rates', attendees: ['one'] }
    const history = deliveryHistory(profile, 'app-tv')
    const file = { hash: 'pack', index: 1, addons: ['one'] }
    const issue = (host: string) =>
      history.issue(file, 'debrid', `https://${host}.example/video`, 'service')
    const receipt = issue('a')
    expect(recordDelivery(receipt, 'measured', 'direct', -1)).toBe(false)
    recordDelivery(receipt, 'measured', 'direct', 710000)
    recordDelivery(receipt, 'measured', 'direct', 9999999)
    recordDelivery(receipt, 'completed', 'direct')
    const { throughput } = history
    expect(throughput(file, 'direct', 'service')).toBe(710000)
    expect(throughput(file, 'proxy', 'service')).toBeUndefined()
    expect(
      throughput({ ...file, index: 2 }, 'direct', 'service'),
    ).toBeUndefined()
    expect(throughput(file, 'direct', 'other')).toBeUndefined()
    expect(
      deliveryHistory({ ...profile, attendees: ['two'] }, 'app-tv').throughput(
        file,
        'direct',
        'service',
      ),
    ).toBeUndefined()
    issue('b')
    expect(throughput(file, 'direct', 'service')).toBeUndefined()
    issue('a')
    vi.advanceTimersByTime(31 * 60_000)
    issue('a')
    expect(throughput(file, 'direct', 'service')).toBeUndefined()
  } finally {
    vi.useRealTimers()
  }
})
