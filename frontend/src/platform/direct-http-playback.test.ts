import { DatabaseSync } from 'node:sqlite'
import {
  audioTrack,
  hevcSetup,
  matroska,
  videoTrack,
} from '../../test/matroska'
import {
  names,
  link,
  torrent,
  at,
  type Probe,
  video,
  type Answer,
  logged,
  later,
  casa,
  found,
  redirect,
  dubbed,
  reader,
  holds,
  cdn,
  lower,
} from '../../test/direct-http'
import { expect, onTestFinished, test, vi } from 'vite-plus/test'
import {
  useFixture,
  type Fixture,
} from '../../../packages/engine/test/fixture.ts'
import { stremioAddon } from '../../server/addons/stremio'
import { firstAnswering, forgetDirectLinks } from '../../server/direct-probe'
import { matchedFiles } from '../../server/episode-mapping'
import { forgetKeyFailures } from '../../server/key-rests'
import { playbackFile, tracksFile } from '../../server/playback-file'
import { closeFileTracks, recordTracks } from '../../server/file-tracks'
import { forgetAddonAnswers, PATIENCE_MS } from '../../server/sources'
import { tvOrigin, tvOwner } from '../../test/finder'
import * as owners from './owners'
import { serveVideo } from './video-proxy'
import { setRequestAccount, withRequestScope } from './server-env'
import { hashOf, type Listed } from '../../test/real-debrid'
import { type TorBoxFile } from '../../test/torbox'

const account = '00000000-0000-4000-8000-000000000001'
vi.mock('../../server/addons/index', async (original) => {
  const known = await original<typeof import('../../server/addons/index')>()
  const { withConfigured } = await import('../../server/addons/configured')
  return {
    ...known,
    addons: withConfigured(
      known.addons,
      JSON.stringify([
        {
          name: 'personal',
          ownerAccount: '00000000-0000-4000-8000-000000000001',
          url: 'https://personal.example/SECRET-key/',
        },
      ]),
    ),
  }
})

test('Cast and malformed capabilities never query the personal addon', async () => {
  const { site, personalLookup } = await casa(useFixture(), [])
  const play = (capabilities: unknown) =>
    withRequestScope(() => {
      setRequestAccount(account)
      return site({ capabilities })
    })
  for (const capabilities of [
    { cast: true, audio: 42 },
    { cast: true },
    { cast: 'true' },
    { audio: 42 },
    { extension: 1 },
    null,
    [],
  ]) {
    const answer = await play(capabilities)
    expect(personalLookup).not.toHaveBeenCalled()
    expect(answer.url).toBeUndefined()
  }
  await play({ audio: ['AAC'] })
  expect(personalLookup).toHaveBeenCalledOnce()
})

test('only the signed-in account can play its addon redirect, even after a cache hit', async () => {
  const final = at('personal.mp4?ticket=temporary')
  const start = 'https://personal.example/SECRET-key/play'
  const { site, device, asked } = await casa(useFixture(), [], {
    probe: ({ url }) => (url === start ? redirect(final) : video()),
    personal: [link('', { url: start })],
  })
  const play = (id: string) =>
    withRequestScope(() => {
      setRequestAccount(id)
      return site({ ownerAccount: account })
    })
  const answer = await play(account)
  expect(JSON.stringify(answer)).not.toContain(account)
  expect(JSON.stringify(answer)).not.toContain('SECRET-key')
  expect(answer).toMatchObject({
    url: final,
    proxy: expect.stringMatching(/^\/api\/video\//),
  })
  expect(await play(account)).toMatchObject({ url: final })
  vi.spyOn(owners, 'currentActor').mockResolvedValue(tvOwner)
  const fallback = (id: string) =>
    withRequestScope(() => {
      setRequestAccount(id)
      const path = answer.proxy!
      return serveVideo(new Request(tvOrigin + path), path.split('/').at(-1)!)
    })
  expect((await fallback(account)).status).toBe(200)
  const before = asked.length
  const other = account.slice(0, -1) + '2'
  expect((await fallback(other)).ok).toBe(false)
  expect((await play(other)).url).toBeUndefined()
  const cast = await withRequestScope(() => {
    setRequestAccount(account)
    return site({ capabilities: { cast: true } })
  })
  expect(cast.url).toBeUndefined()
  expect((await device({ ownerAccount: account })).url).toBeUndefined()
  expect(asked).toHaveLength(before)
})

test("a Casa without debrid plays a link ahead of the device's own peers", async () => {
  const { device, asked } = await casa(useFixture(), [
    torrent('a'),
    link('one.mp4'),
  ])
  const played = await device()
  expect(played).toMatchObject({ status: 200, url: at('one.mp4') })
  expect(played.torrent).toBeUndefined()
  expect(asked.map(({ method, url }) => [method, url])).toEqual([
    ['HEAD', at('one.mp4')],
  ])
  // The player failed on it: her peers are next.
  expect(await device({ failedFiles: [played.fileId] })).toMatchObject({
    torrent: { infoHash: hashOf('a') },
  })
  expect(played.sourceDetails).toHaveLength(2)
})

test('the wait for the links is timed apart, and a play without one says none (#5921)', async () => {
  const slow = () =>
    new Promise<Response>((resolve) => setTimeout(() => resolve(video()), 80))
  const { device } = await casa(
    useFixture(),
    [torrent('a'), link('one.mp4'), link('two.mp4')],
    {
      probe: ({ url }) =>
        url === at('one.mp4') ? found({ status: 404 }) : slow(),
    },
  )
  const played = await device()
  expect(played.url).toBe(at('two.mp4'))
  expect(played.discovery.directMs).toBeGreaterThanOrEqual(75)
  expect(logged.join()).toMatch(/resolver: .*direct-links \d+ms/)
  const failedFiles = [...(played.rejectedFiles ?? []), played.fileId]
  const peers = await device({ failedFiles })
  expect(peers.torrent).toBeDefined()
  expect(peers.discovery).not.toHaveProperty('directMs')
})

test('a link that the network does not carry goes after one that it does, and after such a file (#5448)', async () => {
  const sized = (path: string, gigabytes: number) =>
    link(path, { title: `Filme Dublado 💾 ${gigabytes} GB` })
  const { device } = await casa(
    useFixture(),
    [sized('heavy.mp4', 110), sized('light.mp4', 4)],
    { files: [['a', { cached: true, name: 'Filme Dublado 720p 💾 2 GB' }]] },
  )
  const opens = async (body: object) => {
    const failedFiles: string[] = []
    const urls: string[] = []
    for (let i = 0; i < 3; i++) {
      const { url, fileId } = await device({ ...body, failedFiles })
      urls.push(url!)
      failedFiles.push(fileId)
    }
    return urls
  }
  const file = 'https://cdn.example/a/film/0'
  expect(await opens({})).toEqual([at('heavy.mp4'), at('light.mp4'), file])
  expect(await opens({ networkSpeed: 5_000_000 })).toEqual([
    at('light.mp4'),
    file,
    at('heavy.mp4'),
  ])
})

test('a link in another language stays behind her language, and a lower one ahead of the peers', async () => {
  const { device } = await casa(useFixture(), [
    torrent('a', '2160p'),
    link('en.mp4', { title: 'Film English', name: '2160p' }),
    link('low.mp4', { name: '720p' }),
  ])
  const { url, sourceDetails } = await device()
  expect(url).toBe(at('low.mp4'))
  expect(sourceDetails.map(({ next }) => next)).toEqual([1, 2, 3])
  const low = sourceDetails[0]!.fileId
  const next = await device({ failedFiles: [low] })
  expect(next.torrent?.infoHash).toBe(hashOf('a'))
  expect(await device({ failedFiles: [low, next.fileId] })).toMatchObject({
    url: at('en.mp4'),
  })
})

test('what TorBox has ready in her language at 1080p plays first; a link fills what it lacks', async () => {
  const { device, asked } = await casa(
    useFixture(),
    [link('two.mp4', { name: '2160p' }), link('one.mp4')],
    {
      files: [
        ['a', { cached: true, name: 'Filme Dublado 1080p' }],
        ['b', { cached: true, name: 'Filme Dublado 720p' }],
        ['c', { name: 'Filme Dublado 1080p' }],
      ],
    },
  )
  const order: string[] = []
  const failedFiles: string[] = []
  for (let i = 0; i < 3; i++) {
    const { url, fileId } = await device({ failedFiles })
    order.push(url!)
    failedFiles.push(fileId)
  }
  expect(order).toEqual([
    'https://cdn.example/a/film/0',
    at('two.mp4'),
    at('one.mp4'),
  ])
  // Then the order the files had without the links: her peers have the 1080p
  // TorBox lacks, and TorBox a 720p.
  const peers = await device({ failedFiles })
  expect(peers.torrent?.infoHash).toBe(hashOf('c'))
  expect(
    await device({ failedFiles: [...failedFiles, peers.fileId] }),
  ).toMatchObject({ url: 'https://cdn.example/b/film/0' })
  // What the debrid opened asked for no link.
  expect(asked).toHaveLength(2)
})

test('a cached NZB plays before a link, and one TorBox lacks waits behind it', async () => {
  const { device } = await casa(useFixture(), [link('one.mp4')], {
    files: [
      ['a', { usenet: true, cached: true, name: 'Filme Dublado 1080p' }],
      ['b', { usenet: true, name: 'Filme Dublado 1080p' }],
      ['c', { cached: true, name: 'Filme Dublado 720p' }],
    ],
  })
  const order: string[] = []
  const failedFiles: string[] = []
  for (let i = 0; i < 3; i++) {
    const { url, fileId } = await device({ failedFiles })
    order.push(url!)
    failedFiles.push(fileId)
  }
  expect(order).toEqual([
    'https://cdn.example/a/film/0',
    at('one.mp4'),
    'https://cdn.example/c/film/0',
  ])
})

test('once the links are dead, TorBox fetches the NZB it lacks', async () => {
  const { device, asked } = await casa(useFixture(), [link('one.mp4')], {
    files: [['a', { usenet: true, name: 'Filme Dublado 1080p' }]],
    probe: () => found({ status: 404 }),
  })
  expect(await device()).toMatchObject({
    status: 202,
    advance: { reason: 'preparing', remaining: 0 },
  })
  // For a client that does not go file by file too; the link stays dead.
  expect(
    await device({ step: undefined, failedFiles: undefined }),
  ).toMatchObject({ status: 409, error: 'preparing' })
  expect(asked).toHaveLength(1)
})

test('a 1080p that Real-Debrid may have is asked of it before a link, on a device with its own peers too', async () => {
  const { device, asked } = await casa(useFixture(), [link('one.mp4')], {
    held: [['a', dubbed]],
  })
  expect(await device()).toMatchObject({
    status: 200,
    url: 'https://cdn.example/a1.mkv',
  })
  expect(asked).toEqual([])
})

test('what Real-Debrid refuses with 451 file_restricted gives way to a link', async () => {
  const { device, download, rd } = await casa(useFixture(), [link('one.mp4')], {
    held: [['b', { ...dubbed, refused: true }]],
  })
  const step = await device()
  expect(step).toMatchObject({
    status: 202,
    advance: { reason: 'file_restricted', remaining: 1 },
  })
  const { fileId } = (step as unknown as { advance: { fileId: string } })
    .advance
  expect(await device({ failedFiles: [fileId] })).toMatchObject({
    status: 200,
    url: at('one.mp4'),
  })
  // The refusal is remembered: the next play goes straight to the link.
  expect(await device()).toMatchObject({ status: 200, url: at('one.mp4') })
  expect(await download()).toMatchObject({ status: 200, url: at('one.mp4') })
  expect(rd!.log.filter((path) => path === 'torrents/addMagnet')).toHaveLength(
    1,
  )
})

test('a file the debrid refused goes after a link in another language in the next play (#5011)', async () => {
  const { device } = await casa(
    useFixture(),
    [link('en.mp4', { title: 'Film English' })],
    {
      key: 'fake-key-direct-refused',
      held: [['b', { ...dubbed, refused: true }]],
    },
  )
  const alone = { torrents: undefined }
  expect(await device(alone)).toMatchObject({
    advance: { reason: 'file_restricted' },
  })
  expect(await device(alone)).toMatchObject({ status: 200, url: at('en.mp4') })
})

/** One play that goes on past `refused` files of the title; how it ended. */
async function pastRefusals(
  fixture: Fixture,
  refused: number,
  links: object[],
) {
  const letters = ['a', 'b', 'c', 'd'].slice(0, refused)
  const { device, rd } = await casa(fixture, links, {
    key: `fake-key-direct-title-${refused}-${links.length}`,
    held: [
      ...letters.map((l): [string, Listed] => [
        l,
        { ...dubbed, refused: true },
      ]),
      ['e', dubbed],
    ],
  })
  const failedFiles: string[] = []
  // Files of the same rank come in the order the addon lists them.
  for (const _ of letters) {
    const step = (await device({ torrents: undefined, failedFiles })) as Answer
    expect(step).toMatchObject({ advance: { reason: 'file_restricted' } })
    failedFiles.push(step.advance!.fileId)
  }
  const added = () => rd!.log.filter((p) => p === 'torrents/addMagnet').length
  expect(added()).toBe(refused)
  return { ended: await device({ torrents: undefined, failedFiles }), added }
}

test('after three refusals of a title, a link goes before the files Real-Debrid was not asked for (#5112)', async () => {
  const { ended, added } = await pastRefusals(useFixture(), 3, [
    link('one.mp4'),
  ])
  expect(ended).toMatchObject({ status: 200, url: at('one.mp4') })
  expect(added()).toBe(3)
})

test.each([
  [
    'whose add was not answered in time',
    'torrents/addMagnet',
    () => {
      throw new DOMException('late', 'TimeoutError')
    },
  ],
  [
    'whose link met an outage',
    'unrestrict/link',
    () => Response.json({ error_code: 25 }, { status: 503 }),
  ],
])(
  'files of a title %s are no refusals of it, and the next play asks for them before a link (#4669, #5112)',
  async (_, path, fails) => {
    const letters = ['a', 'b', 'c', 'd']
    const { device, rd } = await casa(useFixture(), [link('one.mp4')], {
      key: `fake-key-direct-late-${path.length}`,
      held: letters.map((l): [string, Listed] => [l, dubbed]),
    })
    rd!.hooks.set(path, fails)
    const ids = letters.map((l) => playbackFile({ hash: hashOf(l), index: 0 }))
    for (const at of ids.keys()) {
      await device({ torrents: undefined, failedFiles: ids.slice(0, at) })
      // How the key rests after an outage is another rule.
      forgetKeyFailures()
    }
    expect(rd!.log.filter((one) => one === path).length).toBeGreaterThan(2)
    rd!.hooks.clear()
    expect(await device({ torrents: undefined })).toMatchObject({
      status: 200,
      url: 'https://cdn.example/a1.mkv',
    })
  },
)

test('two refusals say nothing of the title, and neither do three without a link in her language', async () => {
  const opened = { status: 200, url: 'https://cdn.example/e1.mkv' }
  const two = await pastRefusals(useFixture(), 2, [link('one.mp4')])
  expect(two.ended).toMatchObject(opened)
  const other = link('en.mp4', { title: 'Film English' })
  const three = await pastRefusals(useFixture(), 3, [other, other])
  expect(three.ended).toMatchObject(opened)
})

test("a file Real-Debrid still has to fetch gives way to a link, and to the device's own peers without one", async () => {
  const { device, asked } = await casa(
    useFixture(),
    [link('one.mp4'), link('en.mp4', { title: 'Film English' })],
    { held: [['c', { ...dubbed, neverReady: true }]] },
  )
  const played = await device()
  expect(played).toMatchObject({ status: 200, url: at('one.mp4') })
  // The player failed on it. One in another language stays behind her peers.
  expect(await device({ failedFiles: [played.fileId] })).toMatchObject({
    torrent: { infoHash: hashOf('c') },
  })
  expect(asked.map(({ url }) => url)).toEqual([at('one.mp4')])
})

test('a link in another language leaves the file to the peers, which bring it sooner', async () => {
  const { device, rd } = await casa(
    useFixture(),
    [link('en.mp4', { title: 'Film English' })],
    { held: [['d', dubbed]] },
  )
  expect(await device()).toMatchObject({ torrent: { infoHash: hashOf('d') } })
  expect(rd!.log).toEqual(['torrents'])
})

test('a link goes ahead of a 1080p the debrid refused, for a client that does not go file by file too', async () => {
  const { download } = await casa(useFixture(), [link('one.mp4')], {
    files: [
      [
        'a',
        {
          cached: true,
          name: 'Filme Dublado 1080p',
          files: { 0: 'readme.txt', 1: 'other.txt' },
        },
      ],
      [
        'b',
        {
          cached: true,
          name: 'Filme Dublado 1080p',
          files: { 0: 'readme.txt', 1: 'other.txt' },
        },
      ],
    ],
  })
  expect(await download()).toMatchObject({ status: 200, url: at('one.mp4') })
})

test('a dead link is skipped before the player, and not asked for again for 15 minutes', async () => {
  const { device, asked, hooks } = await casa(
    useFixture(),
    [
      link('gone.mp4'),
      link('page.mp4'),
      link('down.mp4'),
      link('one.mp4'),
      torrent('a'),
    ],
    {
      probe: ({ url }) => {
        if (url.endsWith('gone.mp4')) return found({ status: 404 })
        if (url.endsWith('page.mp4'))
          return found({ headers: { 'content-type': 'Text/HTML; charset=x' } })
        if (url.endsWith('down.mp4')) throw new TypeError('SECRET refused')
        return video()
      },
    },
  )
  const played = await device()
  expect(played).toMatchObject({ url: at('one.mp4') })
  expect(played.rejectedFiles).toHaveLength(3)
  expect(asked).toHaveLength(4)
  expect(logged.filter((line) => line.includes('resolver direct'))).toEqual([
    'Finder resolver direct status 404',
    'Finder resolver direct page',
    'Finder resolver direct unreachable TypeError',
  ])
  hooks.probe = video
  later(14 * 60_000)
  expect(await device()).toMatchObject({ url: at('one.mp4') })
  expect(asked).toHaveLength(5)
  later(2 * 60_000)
  expect(await device()).toMatchObject({ url: at('gone.mp4') })
})

test('a server that refuses HEAD is asked for the first byte', async () => {
  const { device, asked } = await casa(useFixture(), [link('one.mp4')], {
    probe: ({ method }) =>
      method === 'HEAD' ? found({ status: 405 }) : found({ status: 206 }),
  })
  expect(await device()).toMatchObject({ url: at('one.mp4') })
  expect(asked.map(({ method, headers }) => [method, headers.range])).toEqual([
    ['HEAD', undefined],
    ['GET', 'bytes=0-0'],
  ])
})

test('a link that does not answer in 2.5 s gives way to the next', async () => {
  const { device } = await casa(
    useFixture(),
    [link('slow.mp4'), link('one.mp4')],
    {
      probe: ({ url }, signal) =>
        url.endsWith('one.mp4')
          ? video()
          : new Promise((_, reject) => {
              signal.addEventListener('abort', () => reject(signal.reason))
            }),
    },
  )
  const began = performance.now()
  expect(await device()).toMatchObject({ url: at('one.mp4') })
  expect(performance.now() - began).toBeGreaterThan(2400)
  expect(logged).toContain('Finder resolver direct timeout')
})

const silent: Probe = (_, signal) =>
  new Promise((_resolve, reject) =>
    signal.addEventListener('abort', () => reject(signal.reason)),
  )

test('silent links in a row take little more than one, and the best that answers plays (failure 76)', async () => {
  const { device, asked } = await casa(
    useFixture(),
    ['1', '2', '3', '4'].map((n) => link(`${n}.mp4`)),
    {
      probe: (one, signal) =>
        /[12]\.mp4$/.test(one.url) ? silent(one, signal) : video(),
    },
  )
  const started = performance.now()
  // The fourth answers long before the first two are over, and waits its turn.
  expect(await device()).toMatchObject({ status: 200, url: at('3.mp4') })
  // One after the other they took over 5 s.
  expect(performance.now() - started).toBeLessThan(4200)
  expect(asked.map(({ url }) => url)).toEqual(
    ['1', '2', '3', '4'].map((n) => at(`${n}.mp4`)),
  )
})

test('a slow link that answers still plays, and the ones asked for beside it count for nothing (failure 76)', async () => {
  const { device, asked, hooks } = await casa(
    useFixture(),
    ['1', '2', '3', '4', '5', '6'].map((n) => link(`${n}.mp4`)),
    {
      probe: async (one, signal) => {
        if (!one.url.endsWith('1.mp4')) return silent(one, signal)
        await new Promise((resolve) => setTimeout(resolve, 1300))
        return video()
      },
    },
  )
  const play = 'p'.repeat(16)
  const played = await device({ play })
  expect(played).toMatchObject({ status: 200, url: at('1.mp4') })
  expect(asked).toHaveLength(3)
  // They were stopped, and not found dead: the play may still open four.
  hooks.probe = video
  const failedFiles = [played.fileId]
  for (const n of ['2', '3', '4', '5']) {
    const next = await device({ play, failedFiles })
    expect(next).toMatchObject({ status: 200, url: at(`${n}.mp4`) })
    failedFiles.push(next.fileId)
  }
})

test('one play asks for at most five links, over all its requests', async () => {
  const links = Array.from({ length: 7 }, (_, i) => link(`${i}.mp4`))
  const { device, asked, hooks } = await casa(
    useFixture(),
    [...links, torrent('a')],
    {
      probe: () => found({ status: 503 }),
    },
  )
  const peers = { torrent: { infoHash: hashOf('a') } }
  expect(await device({ play: 'play-number-1' })).toMatchObject(peers)
  expect(asked).toHaveLength(5)
  hooks.probe = video
  expect(await device({ play: 'play-number-1' })).toMatchObject(peers)
  expect(asked).toHaveLength(5)
  expect(await device({ play: 'play-number-2' })).toMatchObject({
    url: at('5.mp4'),
  })
})

test('the redirects are followed, at most three, and what plays is where they end', async () => {
  const hop = (url: string) => /(\d)\.mp4$/.exec(url)![1]!
  const { device } = await casa(useFixture(), [link('4.mp4'), link('3.mp4')], {
    probe: ({ url }) =>
      hop(url) === '0'
        ? video()
        : redirect(`/SECRET/${Number(hop(url)) - 1}.mp4`),
  })
  expect(await device()).toMatchObject({ url: at('0.mp4') })
  expect(logged).toContain('Finder resolver direct redirects')
})

test('no address that is unsafe is asked for: the listed one, what its name resolves to, or a redirect', async () => {
  const unsafe = [
    'http://vod.example/SECRET.mp4',
    'https://user:SECRET@vod.example/a.mp4',
    'https://localhost/SECRET.mp4',
    'https://127.0.0.1/SECRET.mp4',
    'https://2130706433/SECRET.mp4',
    'https://10.0.0.8/SECRET.mp4',
    'https://192.168.0.1/SECRET.mp4',
    'https://169.254.169.254/SECRET.mp4',
    'https://[::1]/SECRET.mp4',
    'https://[fd00::1]/SECRET.mp4',
    'https://[::ffff:10.0.0.1]/SECRET.mp4',
    'https://torrentio.test./SECRET.mp4',
    'file:///SECRET.mp4',
  ]
  names.set('inside.example', ['93.184.215.14', '10.1.2.3'])
  names.set('inside6.example', ['fe80::1'])
  names.set('nowhere.example', [])
  const { device, asked, hooks } = await casa(
    useFixture(),
    [
      ...unsafe.map((url) => link('', { url })),
      link('', { url: 'https://inside.example/SECRET.mp4' }),
      link('', { url: 'https://inside6.example/SECRET.mp4' }),
      link('', { url: 'https://nowhere.example/SECRET.mp4' }),
      link('hop.mp4'),
      torrent('a'),
    ],
    { probe: () => redirect('https://192.168.0.1/SECRET.mp4') },
  )
  const played = await device()
  expect(played.torrent?.infoHash).toBe(hashOf('a'))
  // Only the ones whose address says nothing are listed at all.
  expect(played.sourceDetails).toHaveLength(5)
  expect(asked.map(({ url }) => url)).toEqual([at('hop.mp4')])
  for (const target of [
    'http://vod.example/SECRET.mp4',
    'https://user:SECRET@vod.example/b.mp4',
    'https://inside.example/SECRET.mp4',
  ]) {
    forgetDirectLinks()
    asked.length = 0
    hooks.probe = () => redirect(target)
    expect((await device()).torrent?.infoHash).toBe(hashOf('a'))
    expect(asked.map(({ url }) => url)).toEqual([at('hop.mp4')])
  }
})

test('the app gets the headers a link asks for, and none that is not on the list', async () => {
  const { device, asked } = await casa(useFixture(), [
    link('one.m3u8', {
      headers: {
        referer: 'https://site.example/',
        Origin: 'https://site.example',
        'User-Agent': 'Player',
        Authorization: 'Bearer SECRET',
        Cookie: 'SECRET',
        'X-Key': 'SECRET',
      },
    }),
  ])
  const sent = {
    Referer: 'https://site.example/',
    Origin: 'https://site.example',
    'User-Agent': 'Player',
  }
  const { url, headers } = await device()
  expect({ url, headers }).toEqual({ url: at('one.m3u8'), headers: sent })
  expect(asked[0]!.headers).toEqual({
    referer: sent.Referer,
    origin: sent.Origin,
    'user-agent': sent['User-Agent'],
  })
})

test('a Download, and an app that sends no headers, take one file that asks for none', async () => {
  const headers = { Referer: 'https://site.example/' }
  const { download, asked } = await casa(
    useFixture(),
    [
      link('gated.mp4', { headers }),
      link('key.mp4', { headers: { Authorization: 'Bearer SECRET' } }),
      link('list.m3u8'),
      link('hidden'),
      link('one.mp4'),
    ],
    {
      probe: ({ url }) =>
        url.endsWith('hidden')
          ? found({
              headers: { 'content-type': 'application/vnd.apple.mpegurl' },
            })
          : video(),
    },
  )
  const { status, url, headers: sent } = await download({ quality: 1080 })
  expect({ status, url, sent }).toEqual({
    status: 200,
    url: at('one.mp4'),
    sent: undefined,
  })
  expect(asked.map((one) => one.url)).toEqual([at('hidden'), at('one.mp4')])
})

test('the website takes only a link its browser opens as it is', async () => {
  const { site } = await casa(
    useFixture(),
    [
      link('gated.mp4', { headers: { Referer: 'https://site.example/' } }),
      link('list.m3u8'),
      link('film.mkv'),
      link('not-ready.mp4', { hints: { notWebReady: true } }),
      link('unknown'),
      link('dts.mp4', { title: 'Filme Dublado DTS' }),
      link('one.mp4'),
      torrent('a'),
    ],
    {
      probe: ({ url }) =>
        url.endsWith('unknown')
          ? found({ headers: { 'content-type': 'video/x-matroska' } })
          : video(),
    },
  )
  const capabilities = {
    video: ['H.264'],
    audio: [],
    nativeContainers: ['mp4', 'webm'],
  }
  const played = await site({ capabilities })
  expect(played).toMatchObject({ status: 200, url: at('one.mp4') })
  expect(played.headers).toBeUndefined()
  // With no other left, the torrent goes to the app: no link in its list.
  const none = await site({
    capabilities,
    failedFiles: played.sourceDetails.map(({ fileId }) => fileId),
  })
  expect(none).toMatchObject({ status: 422, error: 'torrent_only' })
  expect(JSON.stringify(none)).not.toContain('SECRET')
})

test('discovery retains configured links without resolving them', async () => {
  const base = 'https://addon.example/SECRET-key/'
  vi.stubGlobal('fetch', async () =>
    Response.json({
      streams: [
        link('', { url: base + 'play/one.mp4' }),
        link('', { url: 'https://addon.example/play/two.mp4' }),
        link('', { url: 'https://addon.example/proxy/SECRET%2Dkey/3.mp4' }),
        link('', { url: 'https://addon.example/4.mp4?k=SECRET-key' }),
      ],
    }),
  )
  const streams = await stremioAddon('one', base).streams(
    { film: 'tt9000102', from: 0 },
    new AbortController().signal,
  )
  expect(streams.map(({ direct }) => direct?.serverOnly)).toEqual([
    true,
    undefined,
    true,
    true,
  ])
  expect(logged).toEqual([])
})

test('the key alone, out of the settings in the address of the addon, is found too', async () => {
  vi.stubGlobal('fetch', async () =>
    Response.json({
      streams: [link('', { url: 'https://addon.example/get/SECRETKEY/1.mp4' })],
    }),
  )
  const streams = await stremioAddon(
    'one',
    'https://addon.example/sort=size%7Cdebrid=SECRETKEY/',
  ).streams({ film: 'tt9000102', from: 0 }, new AbortController().signal)
  expect(streams[0]?.direct?.serverOnly).toBe(true)
})

test.each([
  ['sort=size', 'movie.mp4?size=1234', 'size', 'SECRETKEY'],
  ['quality=1080p', 'Movie.1080p.mp4', '1080p', 'SECRET'],
])(
  'public %s survives listing, labels, subtitles and redirects',
  async (setting, path, value, key) => {
    const base = 'https://addon.example/' + setting + '%7Cdebrid=' + key + '/'
    const final = 'https://video.example/' + path
    const title = 'Movie.' + value
    const subtitle = 'https://subs.example/' + title + '.srt'
    vi.stubGlobal('fetch', async (url: string) => {
      if (url.startsWith(base + 'stream/'))
        return Response.json({
          streams: [
            { url: final },
            {
              url: base + 'play',
              title,
              subtitles: [
                { lang: 'eng', url: subtitle },
                { lang: 'eng', url: subtitle + '?key=' + key },
              ],
            },
          ],
        })
      return url === base + 'play' ? redirect(final) : video()
    })
    const streams = await stremioAddon('one', base).streams(
      { film: 'tt9000102', from: 0 },
      new AbortController().signal,
    )
    const configured = streams.filter((stream) => stream.direct?.serverOnly)
    expect
      .soft(streams.map((stream) => stream.direct?.url))
      .toEqual([final, base + 'play'])
    expect.soft(configured[0]?.release).toBe(title)
    expect.soft(configured[0]?.privateNames).toBeUndefined()
    expect
      .soft(configured[0]?.inline?.map((offer) => offer.source))
      .toEqual([subtitle])
    const result = await firstAnswering(configured, { language: 'pt-BR' })
    expect(result.link?.url).toBe(final)
  },
)

test.each([
  ['sort=size%7Cdebrid=size', 'size'],
  ['quality=1080p%7Ctoken=1080p', '1080p'],
  ['quality=1080p/1080p', '1080p'],
  ['sort=SECRET', 'SECRET'],
])('a private value stays private in %s', async (settings, key) => {
  const base = 'https://addon.example/' + settings + '/'
  const title = 'Movie.' + key
  vi.stubGlobal('fetch', async () =>
    Response.json({
      streams: [
        { url: 'https://video.example/' + title + '.mp4' },
        { url: 'https://addon.example/' + title + '.mp4', title },
      ],
    }),
  )
  const streams = await stremioAddon('one', base).streams(
    { film: 'tt9000102', from: 0 },
    new AbortController().signal,
  )
  expect(streams).toHaveLength(1)
  expect(streams[0]?.direct?.serverOnly).toBe(true)
  expect(streams[0]?.privateNames?.has(title)).toBe(true)
})

test('private episode names still prove identity and veto conflicting releases', async () => {
  const base = 'https://addon.example/SECRET/'
  const filename = 'Black.Clover.S02E13.Final.Declaration.183.SECRET.mp4'
  const media = { film: 'tt7441658', season: 5, episode: 13, from: 0 }
  vi.stubGlobal('fetch', async () =>
    Response.json({
      streams: [
        { url: base + filename },
        {
          url: base + 'other',
          behaviorHints: { filename },
          title: 'Black.Clover.S02E12.SECRET.mp4',
        },
      ],
    }),
  )
  const streams = await stremioAddon('one', base).streams(
    media,
    new AbortController().signal,
  )
  expect(streams).toHaveLength(2)
  expect(matchedFiles(media, streams)).toMatchObject([{ filename }])
})

test('configured names stay out of the serialized source list and diagnostics', async () => {
  // The configured MediaFusion path in this fixture is /public/.
  const base = 'https://mediafusion.test/public/'
  const final = 'https://video.example/movie.mp4'
  const { deviceResponse } = await casa(useFixture(), [], {
    theirs: [
      { url: base + 'movie.public.mp4' },
      { url: base + 'two', title: 'Movie.p%75blic' },
      { url: base + 'three', description: 'Movie.p%2575blic' },
      { url: base + 'four', behaviorHints: { filename: 'Movie.public.mkv' } },
      { url: base + 'five.public.mp4', title: 'Clean title' },
      { url: base + 'clean.mp4' },
    ],
    probe: ({ url }) => (url === final ? video() : redirect(final)),
  })
  const response = await deviceResponse({ sources: true })
  const body = await response.text()
  const played = JSON.parse(body) as Answer
  expect(played.url).toMatch(/^https:\/\/finder\.example\/api\/video\//)
  expect(played.sourceDetails).toHaveLength(6)
  expect(played.sourceDetails).toContainEqual(
    expect.objectContaining({ release: 'Clean title' }),
  )
  expect(played.sourceDetails).toContainEqual(
    expect.objectContaining({ release: 'clean.mp4' }),
  )
  expect([body, ...response.headers.values(), ...logged].join(' ')).not.toMatch(
    /p(?:u|%75|%2575)blic/i,
  )
})

test('a configured torrent keeps its identity but exposes only clean trackers', async () => {
  const { device, download } = await casa(useFixture(), [], {
    theirs: [
      {
        ...torrent('b'),
        title: 'Movie.public',
        behaviorHints: { filename: 'Movie.p%75blic.mkv' },
        sources: [
          'tracker:https://tracker.example/public/announce',
          'tracker:https://tracker.example/announce',
        ],
      },
    ],
  })
  const played = await device()
  expect(played.torrent).toMatchObject({
    infoHash: hashOf('b'),
    trackers: expect.arrayContaining(['https://tracker.example/announce']),
  })
  const listed = await download()
  expect(listed.error).toBe('torrent_only')
  expect(JSON.stringify([played, listed, logged])).not.toMatch(
    /p(?:u|%75)blic/i,
  )
})

test('a deployment credential stays private after a redirect to a signed CDN URL', async () => {
  const start = 'https://mediafusion.test/public/SECRET/play'
  const final = at('movie.mp4?ticket=temporary')
  const { site } = await casa(useFixture(), [], {
    theirs: [link('', { url: start })],
    probe: ({ url }) => (url === start ? redirect(final) : video()),
  })
  const answer = await site({ ownerAccount: account })
  expect(answer.url).toMatch(/^https:\/\/finder\.example\/api\/video\//)
  expect(JSON.stringify(answer)).not.toMatch(/temporary|SECRET|vod\.example/)
})

test('only the winning configured link is followed to its independent video', async () => {
  const base = 'https://mediafusion.test/public/SECRET/'
  const final = 'https://video.example/episode.mp4'
  const { device, asked } = await casa(useFixture(), [], {
    theirs: ['one', 'two', 'three'].map((id) =>
      link('', { url: base + id + '.mp4' }),
    ),
    probe: ({ method, url }) => {
      if (method === 'HEAD') return found({ status: 501 })
      return url === final ? video() : redirect(final)
    },
  })
  const played = await device()
  expect(played.url).toMatch(/^https:\/\/finder\.example\/api\/video\//)
  expect(
    asked.map(({ method, url, headers }) => [method, url, headers.range]),
  ).toEqual([
    ['HEAD', base + 'one.mp4', undefined],
    ['GET', base + 'one.mp4', 'bytes=0-0'],
    ['GET', final, 'bytes=0-0'],
  ])
  expect(JSON.stringify([played, logged])).not.toContain('SECRET')
})

test('Torrentio warning clips are skipped only on its own video routes', async () => {
  const host = 'https://provider.example'
  const base = host + '/SECRET-key/'
  const path = '/videos/downloading_v3.mp4'
  const other = 'https://movie.example' + path
  vi.stubGlobal('fetch', async (url: string) => {
    if (url.startsWith(base + 'stream/'))
      return Response.json({
        streams: [
          link('', { url: base + 'play' }),
          link('', { url: host + '/videos/failed_access_v3.mp4' }),
          link('', { url: other }),
          link('', { url: host + '/films' + path }),
        ],
      })
    return url === base + 'play' ? redirect(path) : video()
  })
  const streams = await stremioAddon('torrentio', base).streams(
    { film: 'tt9000102', from: 0 },
    new AbortController().signal,
  )
  const asked = { language: 'pt-BR' }
  const result = await firstAnswering(streams, asked)
  expect(result.link?.url).toBe(other)
  expect(logged.filter((line) => line.endsWith(' notice'))).toHaveLength(2)
  expect((await firstAnswering(streams.slice(-1), asked)).link?.url).toBe(
    host + '/films' + path,
  )
})

/** What a server says of a file of `size` bytes, by either way of asking. */
const sized =
  (size: number | undefined, type = 'video/mp4', head = true): Probe =>
  ({ method }) => {
    if (method === 'HEAD' && !head) return found({ status: 405 })
    const length = size === undefined ? {} : { 'content-length': String(size) }
    if (method === 'HEAD')
      return found({ headers: { 'content-type': type, ...length } })
    const range = `bytes 0-0/${size ?? '*'}`
    return found({
      status: 206,
      headers: {
        'content-type': type,
        'content-length': '1',
        'content-range': range,
      },
    })
  }

test('a clip too small for any title is skipped by its size, whatever its source is called (#6083)', async () => {
  const mpegurl = 'application/vnd.apple.mpegurl'
  const cases: [name: string, file: string, probe: Probe, skips: boolean][] = [
    ['clip', 'one.mp4', sized(118_743), true],
    ['clip, HEAD refused', 'one.mp4', sized(118_743, 'video/mp4', false), true],
    ['clip in MKV', 'one.mkv', sized(174_313, 'video/x-matroska'), true],
    ['file', 'one.mp4', sized(300_000_000), false],
    ['file, HEAD refused', 'one.mp4', sized(3e8, 'video/mp4', false), false],
    ['no size', 'one.mp4', sized(undefined), false],
    [
      'no size, HEAD refused',
      'one.mp4',
      sized(undefined, 'video/mp4', false),
      false,
    ],
    ['zero', 'one.mp4', sized(0), false],
    ['playlist', 'one.m3u8', sized(4000, mpegurl), false],
  ]
  for (const [name, file, probe, skips] of cases) {
    forgetDirectLinks()
    forgetAddonAnswers()
    logged.length = 0
    const { device, asked } = await casa(
      useFixture(),
      [link(file), link('next.mp4')],
      {
        probe: (one, signal) =>
          one.url === at(file) ? probe(one, signal) : video(),
      },
    )
    const { url } = await device()
    const own = asked.filter((one) => one.url === at(file)).length
    const told = logged.filter((line) => line.endsWith(' notice')).length
    // The second request is the first byte, or the text of the playlist.
    const asks = /refused|playlist/.test(name) ? 2 : 1
    expect({ name, url, told, own }).toEqual({
      name,
      url: at(skips ? 'next.mp4' : file),
      told: skips ? 1 : 0,
      own: asks,
    })
  }
})

test('cancellation stops the range fallback without resting the configured link', async () => {
  const url = 'https://addon.example/SECRET-key/play.mp4'
  const stop = new AbortController()
  const methods: string[] = []
  vi.stubGlobal('fetch', async (_: string, init: RequestInit) => {
    if (!init.method) return Response.json({ streams: [link('', { url })] })
    methods.push(init.method)
    stop.abort()
    return found({ status: 405 })
  })
  const addon = stremioAddon('one', 'https://addon.example/SECRET-key/')
  const streams = await addon.streams(
    { film: 'tt9000102', from: 0 },
    stop.signal,
  )
  const asked = { language: 'pt-BR', signal: stop.signal }
  const cancelled = firstAnswering(streams, asked)
  await expect(cancelled).rejects.toMatchObject({ name: 'AbortError' })
  expect(methods).toEqual(['HEAD'])
  vi.stubGlobal('fetch', async (input: string) =>
    input === url ? redirect(at('episode.mp4')) : video(),
  )
  expect((await firstAnswering(streams, { language: 'pt-BR' })).link?.url).toBe(
    at('episode.mp4'),
  )
})

test('a private playlist cannot expose its segments, even behind a video name', async () => {
  const { device } = await casa(useFixture(), [torrent('a')], {
    theirs: [link('', { url: 'https://mediafusion.test/public/SECRET/a.mp4' })],
    probe: () =>
      found({ headers: { 'content-type': 'application/vnd.apple.mpegurl' } }),
  })
  expect((await device()).torrent?.infoHash).toBe(hashOf('a'))
  expect(logged).toContain('Finder resolver direct unplayable')
})

test('short addon keys stay out of requests to other origins and the player', async () => {
  const base = 'https://addon.example/public/SECRET/'
  const safe = 'https://movie.example/safe.mp4'
  const sent: [string, HeadersInit | undefined][] = []
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    if (url.startsWith(base + 'stream/'))
      return Response.json({
        streams: [
          link('', { url: safe + '?key=SECRET' }),
          link('', { url: safe + '?key=SE%43RET&bad=%' }),
          link('', { url: 'https://addon.example:8443/SE%43RET/two.mp4' }),
          link('', {
            url: safe + '?ua',
            headers: { 'User-Agent': 'Player/SECRET' },
          }),
          link('', { url: safe }),
        ],
      })
    sent.push([url, init.headers])
    return video()
  })
  const streams = await stremioAddon('one', base).streams(
    { film: 'tt9000102', from: 0 },
    new AbortController().signal,
  )
  const { link: opened } = await firstAnswering(streams, { language: 'pt-BR' })
  expect(sent).toEqual([[safe, {}]])
  expect(opened?.url).toBe(safe)
  expect(JSON.stringify([opened, logged])).not.toContain('SECRET')
})

test('a redirect cannot publish the addon key in another host or a header', async () => {
  const base = 'https://addon.example/SECRET-key/'
  const safe = 'https://movie.example/episode.mp4'
  const sent: string[] = []
  vi.stubGlobal('fetch', async (url: string) => {
    if (url.startsWith(base + 'stream/'))
      return Response.json({
        streams: [
          link('', { url: base + 'one' }),
          link('', { url: base + 'two', headers: { Referer: base } }),
          link('', { url: safe }),
        ],
      })
    sent.push(url)
    if (url === base + 'one') return redirect(safe + '?key=SECRET%2Dkey')
    if (url === base + 'two') return redirect(safe)
    return video()
  })
  const streams = await stremioAddon('one', base).streams(
    { film: 'tt9000102', from: 0 },
    new AbortController().signal,
  )
  const result = await firstAnswering(streams, { language: 'pt-BR' })
  expect(sent).toEqual([base + 'one', safe])
  expect(result.link?.url).toBe(safe)
  expect(result.link?.headers).toBeUndefined()
  expect(JSON.stringify(result.link)).not.toContain('SECRET')
})

test.each(['tracks', 'fallback'])(
  'the %s GET stops before a private redirect on another port',
  async (step) => {
    const base = 'https://addon.example/public/SECRET/'
    const first = 'https://movie.example/video.mkv'
    const next = 'https://movie.example/next'
    const sent: string[] = []
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      if (url.startsWith(base + 'stream/'))
        return Response.json({ streams: [link('', { url: first })] })
      sent.push(init.method + ' ' + url)
      if (init.method === 'HEAD')
        return step === 'tracks' ? video() : found({ status: 405 })
      if (url === first) return redirect(next)
      if (url === next)
        return redirect('https://addon.example:8443/play?k=SE%43RET')
      return redirect('https://movie.example/final.mp4')
    })
    const streams = await stremioAddon('one', base).streams(
      { film: 'tt9000102', from: 0 },
      new AbortController().signal,
    )
    const result = await firstAnswering(streams, { language: 'pt-BR' })
    expect(sent).toEqual(['HEAD ' + first, 'GET ' + first, 'GET ' + next])
    expect(result.link).toBeUndefined()
  },
)

test('a configured loop, DASH redirect and JSON error give way to video', async () => {
  const base = 'https://mediafusion.test/public/SECRET/'
  const final = 'https://movie.example/episode.mp4'
  const { device, asked } = await casa(useFixture(), [], {
    theirs: ['loop', 'dash', 'error', 'video'].map((id) =>
      link('', { url: base + id }),
    ),
    probe: ({ url }) => {
      if (url === base + 'loop') return redirect(url)
      if (url === base + 'dash') return redirect(final + '.mpd')
      if (url.endsWith('.mpd')) return video()
      if (url === base + 'error') return Response.json({ error: true })
      return url === final ? video() : redirect(final)
    },
  })
  expect((await device()).url).toMatch(
    /^https:\/\/finder\.example\/api\/video\//,
  )
  expect(asked.filter(({ url }) => url === base + 'loop')).toHaveLength(4)
  expect(logged).toContain('Finder resolver direct page')
})

test('a redirect to a private destination plays before peers without exposing either address', async () => {
  const { device } = await casa(useFixture(), [torrent('a')], {
    theirs: [link('one.mp4')],
    probe: ({ url }) =>
      url === at('one.mp4')
        ? redirect('https://mediafusion.test/public/SECRET/one.mp4')
        : video(),
  })
  const played = await device()
  expect(played.url).toMatch(
    /^https:\/\/finder\.example\/api\/video\/[\w-]{43}$/,
  )
  expect(JSON.stringify([played, logged])).not.toMatch(
    /SECRET|mediafusion\.test|vod\.example/,
  )
})

test('a play that goes file by file hears that links are left after the last file of the debrid', async () => {
  const { device } = await casa(useFixture(), [link('one.mp4')], {
    files: [
      [
        'a',
        {
          cached: true,
          name: 'Filme Dublado 1080p',
          files: { 0: 'readme.txt', 1: 'b.txt' },
        },
      ],
    ],
  })
  // No peers of its own: it has only the debrid and the links.
  const step = await device({ torrents: undefined })
  expect(step).toMatchObject({
    status: 202,
    advance: { reason: 'no_source', remaining: 1 },
  })
  const { fileId } = (step as unknown as { advance: { fileId: string } })
    .advance
  expect(
    await device({ torrents: undefined, failedFiles: [fileId] }),
  ).toMatchObject({
    url: at('one.mp4'),
  })
})

test('a client that does not go file by file still gets her peers after the debrid, past dead links too', async () => {
  const files: [string, TorBoxFile][] = [
    [
      'a',
      {
        cached: true,
        name: 'Filme Dublado 1080p',
        files: { 0: 'readme.txt', 1: 'b.txt' },
      },
    ],
    ['b', { name: 'Filme Dublado 720p' }],
  ]
  const older = { step: undefined, failedFiles: undefined }
  const peers = { torrent: { infoHash: hashOf('b') } }
  const without = await casa(useFixture(), [], { files })
  expect(await without.device(older)).toMatchObject(peers)
  forgetAddonAnswers()
  const dead = await casa(useFixture(), [link('one.mp4')], {
    files,
    probe: () => found({ status: 410 }),
  })
  expect(await dead.device(older)).toMatchObject(peers)
})

test.each(['device', 'site'] as const)(
  'a late addon returning 503 cannot end a confirmed download on the %s',
  async (client) => {
    const player = await casa(useFixture(), [], {
      held: [
        ['a', { ...dubbed, neverReady: true }],
        ['b', { name: 'Film English', quality: '720p' }],
      ],
    })
    holds(player.rd!, 'b')
    const serve = fetch
    const delayed = player.rd!.gate()
    const unavailable = vi.fn<() => Promise<Response>>(async () => {
      await delayed.promise
      return new Response(null, { status: 503 })
    })
    vi.stubGlobal('fetch', (input: string | URL, init?: RequestInit) =>
      new URL(input).host === 'brazuca.test'
        ? unavailable()
        : serve(input, init),
    )
    const play = {
      torrents: false,
      play: 'second-addon',
      audio: 'pt-BR',
      capabilities: reader,
    }
    const preparing = {
      status: 202,
      advance: { reason: 'preparing', remaining: 0 },
    }
    expect(await player[client](play)).toMatchObject(preparing)
    expect(unavailable).toHaveBeenCalled()
    delayed.release()
    expect(await player[client]({ ...play, waiting: true })).toMatchObject(
      preparing,
    )
  },
)

test('a ready dub from the late addon plays on the next preparation check', async () => {
  const { rd, site } = await casa(useFixture(), [], {
    held: [
      ['a', { ...dubbed, neverReady: true }],
      ['c', lower],
    ],
  })
  holds(rd!, 'c')
  const delayed = rd!.gate()
  const serve = fetch
  vi.stubGlobal('fetch', async (input: string | URL, init?: RequestInit) => {
    const { host } = new URL(input)
    if (host !== 'brazuca.test' && host !== 'torrentio.test')
      return serve(input, init)
    if (host === 'brazuca.test') await delayed.promise
    const response = await serve('https://torrentio.test/stream', init)
    const { streams } = (await response.json()) as { streams: object[] }
    const index = host === 'brazuca.test' ? 1 : 0
    return Response.json({ streams: [streams[index]] })
  })
  const play = { play: 'late-dub', audio: 'pt-BR', capabilities: reader }
  expect(await site(play)).toMatchObject({
    advance: { reason: 'preparing', remaining: 0 },
  })
  delayed.release()
  expect(await site({ ...play, waiting: true })).toMatchObject({
    url: cdn('c'),
  })
})

async function staleEpisode(
  fixture: Fixture,
  client: 'device' | 'site',
  available = true,
) {
  using db = new DatabaseSync(fixture.database)
  db.exec(`
    INSERT INTO filmes (id,titulo,ano,kind,chave_titulo) VALUES ('tt7441658','Black Clover',2017,'show','black clover');
    INSERT INTO episodios VALUES ('tt54016008','tt7441658',5,13,'Final Declaration',2026,24);
  `)
  const entry = (path: string, filename: string) =>
    link(path, { name: '1080p Japanese', filename, title: filename })
  const streams: object[] = [entry('stale.mkv', 'Black Clover S05E13.mkv')]
  if (client === 'site')
    streams.push({
      ...torrent('a', '1080p Japanese'),
      title: 'Black Clover S05E13 Japanese',
      behaviorHints: { filename: 'Black Clover S05E13.mkv' },
    })
  const { device, site, asked } = await casa(fixture, streams, {
    probe: ({ url, method }) => {
      if (url.endsWith('stale.mkv')) {
        streams.splice(
          0,
          streams.length,
          entry('former.mkv', 'Black Clover S02E13 2018 64.mkv'),
        )
        if (available)
          streams.push(
            entry('right.mkv', 'Black Clover S02E13 Final Declaration 183.mkv'),
          )
        return new Response(null, { status: 404 })
      }
      return new Response(
        method === 'HEAD'
          ? null
          : matroska([
              videoTrack('V_MPEG4/ISO/AVC', 1920, 1080),
              audioTrack({ codec: 'A_AAC', language: 'ja' }),
            ]),
        { headers: { 'content-type': 'video/x-matroska' } },
      )
    },
  })
  const play = client === 'site' ? site : device
  const played = await play({
    capabilities: {
      video: ['H.264'],
      audio: ['AAC'],
      nativeContainers: ['mkv'],
    },
    film: 'tt7441658',
    season: 5,
    episode: 13,
    requestedAudio: 'ja',
  })
  return { played, asked }
}

test('an inaccessible torrent stays available when recovery fails', async () => {
  const { played, asked } = await staleEpisode(useFixture(), 'site', false)
  expect(played).toMatchObject({ status: 422, error: 'torrent_only' })
  expect(asked.map(({ url }) => url)).toEqual([at('stale.mkv')])
})

test.each(['site', 'device'] as const)(
  'a stale direct link recovers Final Declaration without debrid on %s',
  async (client) => {
    const { played, asked } = await staleEpisode(useFixture(), client)
    expect(played).toMatchObject({ status: 200, audio: ['ja'] })
    expect(asked.map(({ url }) => url)).toEqual([
      at('stale.mkv'),
      at('right.mkv'),
      at('right.mkv'),
    ])
  },
)

test.each([
  ['Black Clover', 5, 13, 'ja'],
  ['The Body', 1, 5, 'en'],
  ['The Body', 1, 6, 'en'],
  ['Rick and Morty', 1, 3, 'en'],
  ['Rick and Morty', 1, 4, 'en'],
  ['Rick and Morty', 9, 3, 'en'],
] as const)(
  'private fallback and diagnostics for %s S%iE%i',
  async (show, season, episode, language) => {
    const fixture = useFixture()
    const mapped = show === 'Black Clover'
    const film = mapped ? 'tt7441658' : 'tt9895819'
    const id = mapped ? 'tt54016008' : 'tt9895820'
    using db = new DatabaseSync(fixture.database)
    db.prepare(
      "INSERT INTO filmes (id,titulo,ano,kind,chave_titulo) VALUES (?,?,2017,'show',?)",
    ).run(film, show, show.toLowerCase())
    db.prepare('INSERT INTO episodios VALUES (?,?,?,?,?,2026,24)').run(
      id,
      film,
      season,
      episode,
      mapped ? 'Final Declaration' : 'Episode',
    )
    const base = 'https://mediafusion.test/public/SECRET/'
    const code = mapped ? 'S02E13' : 'S0' + season + 'E0' + episode
    const name = show + '.' + code + '.' + id + '.public.1080p.mkv'
    const entry = (path: string, filename = name) =>
      link('', {
        name: mapped ? '1080p Japanese' : '1080p English',
        url: base + path + '.mkv',
        filename,
        title: name,
      })
    const { deviceResponse, asked } = await casa(fixture, [], {
      theirs: [
        ...(mapped
          ? [
              entry('double', name.replace(code, code + '-14')),
              entry('folder', 'Season03/' + name),
            ]
          : []),
        entry('stale'),
        entry('right'),
      ],
      probe: ({ url, method }) => {
        if (url.endsWith('stale.mkv'))
          return new Response(null, { status: 410 })
        return new Response(
          method === 'HEAD'
            ? null
            : matroska([
                videoTrack('V_MPEG4/ISO/AVC', 1920, 1080),
                audioTrack({ codec: 'A_AAC', language }),
              ]),
          { headers: { 'content-type': 'video/x-matroska' } },
        )
      },
    })
    const response = await deviceResponse({
      film,
      season,
      episode,
      requestedAudio: language,
    })
    const body = await response.text()
    const evidence = response.headers.get('Finder-Discovery')
    expect([body, evidence, ...logged].join(' ')).not.toMatch(
      /mediafusion\.test|SECRET|public|tt\d{7}/,
    )
    expect(response.status).toBe(200)
    expect(asked.map(({ url }) => url)).toEqual([
      base + 'stale.mkv',
      base + 'right.mkv',
      base + 'right.mkv',
    ])
    expect(JSON.parse(body)).toMatchObject({
      url: expect.stringMatching(/^https:\/\/finder\.example\/api\/video\//),
      audio: [language],
    })
    expect(JSON.parse(evidence ?? 'null')).toMatchObject({
      inspected: 1,
      providers: expect.arrayContaining([
        expect.objectContaining({ matched: 2, selected: 1 }),
      ]),
    })
  },
)

test('without debrid an HD reply during a failed probe beats 720p from the first list (#6242)', async () => {
  const late = Promise.withResolvers<void>()
  const original = (path: string, name: string) =>
    link(path, { name, title: 'Filme Portuguese H264 AAC', filename: path })
  const { device, asked } = await casa(
    useFixture(),
    [original('dead.mp4', '1080p'), original('low.mp4', '720p')],
    {
      probe: ({ url }) => {
        if (url !== at('dead.mp4')) return video()
        late.resolve()
        return found({ status: 404 })
      },
    },
  )
  const serve = fetch
  vi.stubGlobal('fetch', async (input: string | URL, init?: RequestInit) => {
    if (new URL(input).host !== 'brazuca.test') return serve(input, init)
    await late.promise
    return Response.json({ streams: [original('hd.mp4', '1080p')] })
  })
  expect(
    await device({
      play: 'late-hd-original',
      audio: 'original',
      capabilities: {
        video: ['H.264'],
        audio: ['AAC'],
        nativeContainers: ['mp4'],
      },
    }),
  ).toMatchObject({ url: at('hd.mp4') })
  expect(asked.map(({ url }) => url)).toEqual([at('dead.mp4'), at('hd.mp4')])
})

test('without debrid a late original HD link cancels a silent UHD probe (#6242)', async () => {
  vi.stubEnv('FILMES_PREPARATION_WIDTH', '2')
  const started = Promise.withResolvers<void>()
  const silent = Promise.withResolvers<Response>()
  let pending: AbortSignal | undefined
  const original = (path: string, name: string) =>
    link(path, { name, title: 'Filme Portuguese H264 AAC', filename: path })
  const { device, asked } = await casa(
    useFixture(),
    [original('uhd.mkv', '2160p')],
    {
      probe: ({ url, method }, signal) => {
        if (url === at('uhd.mkv')) {
          pending = signal
          started.resolve()
          return silent.promise
        }
        return new Response(
          method === 'HEAD'
            ? null
            : matroska([
                videoTrack('V_MPEG4/ISO/AVC', 1920, 1080),
                audioTrack({ codec: 'A_AAC', language: 'por' }),
              ]),
          { headers: { 'content-type': 'video/x-matroska' } },
        )
      },
    },
  )
  const serve = fetch
  vi.stubGlobal('fetch', async (input: string | URL, init?: RequestInit) => {
    if (new URL(input).host !== 'brazuca.test') return serve(input, init)
    await started.promise
    return Response.json({ streams: [original('hd.mkv', '1080p')] })
  })
  const playing = device({
    play: 'late-hd-width-two',
    audio: 'original',
    capabilities: {
      video: ['H.264'],
      audio: ['AAC'],
      nativeContainers: ['mkv'],
    },
  })
  await started.promise
  for (let turn = 0; turn < 20; turn++) await new Promise(setImmediate)
  const cancelled = pending?.aborted
  silent.resolve(found({ status: 404 }))
  expect(await playing).toMatchObject({ url: at('hd.mkv') })
  expect(cancelled).toBe(true)
  expect(
    asked.filter(({ method }) => method === 'HEAD').map(({ url }) => url),
  ).toEqual([at('uhd.mkv'), at('hd.mkv')])
})

test.each([true, false])(
  'without debrid a complete UHD listing still races the other numbering (catalog first: %s) (#6242)',
  async (catalog) => {
    vi.stubEnv('FILMES_PREPARATION_WIDTH', '2')
    const fixture = useFixture()
    using db = new DatabaseSync(fixture.database)
    db.exec(`
    INSERT INTO filmes (id,titulo,ano,kind,chave_titulo) VALUES ('tt7441658','Black Clover',2017,'show','black clover');
    INSERT INTO episodios VALUES ('tt54016008','tt7441658',5,13,'Final Declaration',2026,24);
    INSERT INTO idiomas_originais VALUES ('original-ja','tt7441658','Q5287','ja','japonês','Wikidata','2026-11-20');
  `)
    const silent = Promise.withResolvers<Response>()
    let pending: AbortSignal | undefined
    const { device, asked } = await casa(fixture, [], {
      probe: ({ url, method }, signal) => {
        if (url === at('uhd.mkv')) {
          pending = signal
          return silent.promise
        }
        return new Response(
          method === 'HEAD'
            ? null
            : matroska([
                videoTrack('V_MPEG4/ISO/AVC', 1920, 1080),
                audioTrack({ codec: 'A_AAC', language: 'ja' }),
              ]),
          { headers: { 'content-type': 'video/x-matroska' } },
        )
      },
    })
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    onTestFinished(() => {
      vi.useRealTimers()
    })
    const primary = Promise.withResolvers<Response>()
    const alternate = Promise.withResolvers<Response>()
    const started = Promise.withResolvers<void>()
    const serve = fetch
    vi.stubGlobal('fetch', async (input: string | URL, init?: RequestInit) => {
      const url = new URL(input)
      if (url.host !== 'torrentio.test') return serve(input, init)
      started.resolve()
      return decodeURIComponent(url.pathname).includes(':5:13')
        ? primary.promise
        : alternate.promise
    })
    const answer = (canonical: boolean, hd: boolean) => {
      const name = canonical
        ? 'Black Clover S05E13 Final Declaration.mkv'
        : 'Black Clover S02E13 Final Declaration 183.mkv'
      const provider = canonical ? primary : alternate
      provider.resolve(
        Response.json({
          streams: [
            link(hd ? 'hd.mkv' : 'uhd.mkv', {
              name: hd ? '1080p Japanese' : '2160p Japanese',
              title: name,
              filename: name,
            }),
          ],
        }),
      )
    }
    const playing = device({
      film: 'tt7441658',
      season: 5,
      episode: 13,
      play: 'episode-width-' + String(catalog),
      requestedAudio: 'ja',
      audio: 'original',
      capabilities: {
        video: ['H.264'],
        audio: ['AAC'],
        nativeContainers: ['mkv'],
      },
    })
    await started.promise
    await vi.advanceTimersByTimeAsync(PATIENCE_MS)
    answer(catalog, false)
    for (let turn = 0; turn < 20; turn++) await new Promise(setImmediate)
    expect(pending).toBeDefined()
    answer(!catalog, true)
    for (let turn = 0; turn < 20; turn++) await new Promise(setImmediate)
    const cancelled = pending?.aborted
    silent.resolve(found({ status: 404 }))
    expect(await playing).toMatchObject({ url: at('hd.mkv') })
    expect(cancelled).toBe(true)
    expect(
      asked.filter(({ method }) => method === 'HEAD').map(({ url }) => url),
    ).toEqual([at('uhd.mkv'), at('hd.mkv')])
  },
)

test.each([
  'original',
  'initial',
  'deep',
  'initial-deep',
  'supported-deep',
  'other-audio',
  'unsupported',
  'serial',
  'low',
  'blocked',
])(
  'without debrid an HD torrent races a silent UHD link (%s) (#6242)',
  async (mode) => {
    vi.stubEnv('FILMES_PREPARATION_WIDTH', mode === 'serial' ? '1' : '2')
    const started = Promise.withResolvers<void>()
    const silent = Promise.withResolvers<Response>()
    let pending: AbortSignal | undefined
    const initial = mode.startsWith('initial')
    const wins = ['original', 'initial', 'serial', 'supported-deep'].includes(
      mode,
    )
    const peer = {
      ...torrent('b', mode === 'low' ? '720p' : '1080p'),
      title:
        mode === 'other-audio'
          ? 'Filme English H264 AAC'
          : mode.endsWith('deep')
            ? 'Filme Portuguese x265 10bit AAC'
            : 'Filme Portuguese H264 AAC',
    }
    const { device, asked } = await casa(
      useFixture(),
      [
        link('uhd.mkv', {
          name: '2160p',
          title: 'Filme Portuguese H264 AAC',
          filename: 'uhd.mkv',
        }),
        ...(initial ? [peer] : []),
      ],
      {
        probe: ({ method }, signal) => {
          if (method === 'HEAD') {
            pending = signal
            started.resolve()
            return silent.promise
          }
          return new Response(
            matroska([
              videoTrack('V_MPEG4/ISO/AVC', 3840, 2160),
              audioTrack({ codec: 'A_AAC', language: 'por' }),
            ]),
            { headers: { 'content-type': 'video/x-matroska' } },
          )
        },
      },
    )
    const serve = fetch
    vi.stubGlobal('fetch', async (input: string | URL, init?: RequestInit) => {
      if (new URL(input).host !== 'brazuca.test') return serve(input, init)
      if (!initial) await started.promise
      return Response.json({ streams: initial ? [] : [peer] })
    })
    const playing = device({
      play: 'late-peer-' + mode,
      failedFiles:
        mode === 'blocked'
          ? [playbackFile({ hash: hashOf('b'), index: 0 })]
          : [],
      torrents: mode !== 'unsupported',
      audio: 'original',
      capabilities: {
        video: ['H.264', 'HEVC'],
        tenBits: mode === 'supported-deep' ? ['HEVC'] : [],
        audio: ['AAC'],
        nativeContainers: ['mkv'],
      },
    })
    await Promise.race([started.promise, playing])
    for (let turn = 0; turn < 20; turn++) await new Promise(setImmediate)
    const cancelled = pending?.aborted
    const finished = await Promise.race([
      playing.then(() => true),
      new Promise<boolean>((resolve) => setImmediate(() => resolve(false))),
    ])
    silent.resolve(
      new Response(null, { headers: { 'content-type': 'video/x-matroska' } }),
    )
    const result = await playing
    expect(finished).toBe(wins)
    expect(cancelled).toBe(pending ? wins : undefined)
    expect(result).toMatchObject(
      wins
        ? { status: 200, torrent: { infoHash: hashOf('b') } }
        : {
            url: at('uhd.mkv'),
            ...(mode.endsWith('deep') ? { remaining: 0 } : {}),
          },
    )
    expect(
      asked.filter(({ method }) => method === 'HEAD').map(({ url }) => url),
    ).toEqual(pending ? [at('uhd.mkv')] : [])
  },
)

for (const initial of [true, false])
  for (const only of [true, false]) {
    test.each([
      'guess',
      'named',
      'heard',
      'wrong-track',
      'link-original',
      'link-dub',
      'link-unknown',
      'link-deep',
      'link-deep-supported',
      'link-deep-8bit',
      'link-hidden-deep',
    ])(
      `an English original needs matching audio and a decoder (%s, initial ${initial}, acceptedAudio ${only}) (#6242)`,
      async (mode) => {
        vi.stubEnv('FILMES_PREPARATION_WIDTH', '2')
        const started = Promise.withResolvers<void>()
        const silent = Promise.withResolvers<Response>()
        let pending: AbortSignal | undefined
        const direct = mode.startsWith('link-')
        const deep = mode.includes('deep')
        const title = mode.startsWith('link-deep')
          ? 'Film English x265 10bit AAC'
          : mode === 'named' || mode === 'wrong-track'
            ? 'Film English H264 AAC'
            : 'Film H264 AAC'
        const other = direct
          ? link('hd.mkv', { title, filename: 'hd.mkv' })
          : { ...torrent('b'), title }
        const fixture = useFixture()
        // With a single original the language order needs no preliminary addon lookup.
        if (only) {
          using db = new DatabaseSync(fixture.database)
          db.exec(
            "DELETE FROM idiomas_originais WHERE filme_id='tt9055801' AND codigo='pt'",
          )
        }
        const { device } = await casa(
          fixture,
          [
            link('uhd.mkv', {
              name: '2160p',
              title: 'Film English H264 AAC',
              filename: 'uhd.mkv',
            }),
            ...(initial ? [other] : []),
          ],
          {
            probe: ({ url, method }, signal) => {
              if (url === at('uhd.mkv') && method === 'HEAD') {
                pending = signal
                started.resolve()
                return silent.promise
              }
              const language =
                url === at('uhd.mkv') || mode === 'link-original' || deep
                  ? 'eng'
                  : 'spa'
              return new Response(
                method === 'HEAD'
                  ? null
                  : mode === 'link-unknown' && url === at('hd.mkv')
                    ? new Uint8Array()
                    : matroska([
                        deep && url === at('hd.mkv')
                          ? videoTrack(
                              'V_MPEGH/ISO/HEVC',
                              1920,
                              1080,
                              hevcSetup(mode === 'link-deep-8bit' ? 8 : 10),
                            )
                          : videoTrack('V_MPEG4/ISO/AVC', 3840, 2160),
                        audioTrack({ codec: 'A_AAC', language }),
                      ]),
                { headers: { 'content-type': 'video/x-matroska' } },
              )
            },
          },
        )
        onTestFinished(closeFileTracks)
        if (mode === 'heard' || mode === 'wrong-track')
          recordTracks(tracksFile({ hash: hashOf('b'), index: 0 }), {
            source: 'header',
            video: { codec: 'h264', width: 1920, height: 1080 },
            audio: [
              {
                language: mode === 'heard' ? 'en' : 'es',
                codec: 'aac',
                channels: 2,
                role: 'main',
                default: true,
              },
            ],
          })
        const serve = fetch
        vi.stubGlobal(
          'fetch',
          async (input: string | URL, init?: RequestInit) => {
            if (new URL(input).host !== 'brazuca.test')
              return serve(input, init)
            if (!initial) await started.promise
            return Response.json({ streams: initial ? [] : [other] })
          },
        )
        const playing = device({
          film: 'tt9055801',
          audio: 'original',
          play: 'evidence-' + mode + String(initial) + String(only),
          ...(only ? { acceptedAudio: ['original'] } : {}),
          capabilities: {
            video: ['H.264', 'HEVC'],
            tenBits: mode === 'link-deep-supported' ? ['HEVC'] : [],
            skipUnplayable: only,
            audio: ['AAC'],
            nativeContainers: ['mkv'],
          },
        })
        await Promise.race([started.promise, playing])
        for (let turn = 0; turn < 20; turn++) await new Promise(setImmediate)
        const finished = await Promise.race([
          playing.then(() => true),
          new Promise<boolean>((resolve) => setImmediate(() => resolve(false))),
        ])
        const aborted = pending?.aborted
        silent.resolve(
          new Response(null, {
            headers: { 'content-type': 'video/x-matroska' },
          }),
        )
        const result = await playing
        const wins = [
          'named',
          'heard',
          'link-original',
          'link-deep-supported',
          'link-deep-8bit',
        ].includes(mode)
        expect(finished).toBe(wins)
        expect(aborted).toBe(pending ? wins : undefined)
        expect(result).toMatchObject(
          wins && !direct
            ? { torrent: { infoHash: hashOf('b') } }
            : {
                url: at(wins ? 'hd.mkv' : 'uhd.mkv'),
                ...(deep && !wins ? { remaining: 0 } : {}),
              },
        )
      },
    )
  }
