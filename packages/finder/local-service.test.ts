import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import {
  closeLocal,
  findLocalService,
  knownLocalService,
  declineMotor,
  motorInstallers,
  offersMotor,
  openLocal,
  nativeMatroska,
  rememberedRemux,
  rememberRemux,
  rememberLocalService,
  audioFingerprint,
  seekThumbnails,
  torrentSpeeds,
  TorrentUnavailable,
  type LocalService,
} from './local-service.ts'

type Call = { url: string; init?: RequestInit; body: string }

/** A loopback with whatever answers given: no network. */
function loopback(answers: Record<string, () => Response>) {
  const calls: Call[] = []
  const fetcher = (async (
    input: string | URL | Request,
    init?: RequestInit,
  ) => {
    const url =
      typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.href
          : input.url
    const body = typeof init?.body === 'string' ? init.body : ''
    calls.push({ url, init, body })
    const answer = answers[url]
    if (!answer) throw new TypeError('Failed to fetch')
    return answer()
  }) as typeof fetch
  return { fetcher, calls }
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status })

const motor: LocalService = {
  base: 'http://127.0.0.1:11471/',
  kind: 'motor',
  remux: true,
}
const hash = 'E8F4646F2F9980F97838B1CEA2A709AEEA44A530'

await test('the site finds the Motor on the loopback, and Stremio only without it', async () => {
  const ready = () =>
    json({ service: 'filmes-motor', ready: true, remux: true })
  const stremio = () => json({ values: {} })
  let found = await findLocalService(
    loopback({
      'http://127.0.0.1:11471/filmes': ready,
      'http://127.0.0.1:11470/settings': stremio,
    }).fetcher,
  )
  assert.deepEqual(found, motor)
  found = await findLocalService(
    loopback({
      'http://127.0.0.1:11471/filmes': () =>
        json({
          service: 'filmes-motor',
          ready: true,
          remux: true,
          episodes: true,
        }),
    }).fetcher,
  )
  assert.deepEqual(found, { ...motor, episodes: true })

  // The Motor still starting its engine is not ready; Stremio's service is.
  found = await findLocalService(
    loopback({
      'http://127.0.0.1:11471/filmes': () =>
        json({ service: 'filmes-motor', ready: false }),
      'http://127.0.0.1:11470/settings': stremio,
    }).fetcher,
  )
  // Stremio's service ships its own ffmpeg.
  assert.deepEqual(found, {
    base: 'http://127.0.0.1:11470/',
    kind: 'stremio',
    remux: true,
  })

  // Nothing listens, or the person said no to Chrome's question.
  assert.equal(await findLocalService(loopback({}).fetcher), null)
})

await test('a torrent opens in the engine with its trackers and plays the chosen file', async () => {
  const create = `http://127.0.0.1:11471/${hash.toLowerCase()}/create`
  const { fetcher, calls } = loopback({
    [create]: () => json({ files: [{}, {}, {}], guessedFileIdx: 2 }),
  })
  const torrent = {
    infoHash: hash,
    fileIdx: 1,
    trackers: ['udp://tracker.example:1337/announce'],
  }
  const url = await openLocal(motor, { torrent }, fetcher)
  assert.equal(url, `http://127.0.0.1:11471/${hash.toLowerCase()}/1`)
  const body = JSON.parse(calls[0].body)
  assert.equal(calls[0].init?.method, 'POST')
  assert.deepEqual(body.peerSearch.sources, [
    'tracker:udp://tracker.example:1337/announce',
    'dht:' + hash.toLowerCase(),
  ])
  assert.equal(body.guessFileIdx, false)

  // No index from the addon: the engine's guess.
  const guessed = await openLocal(
    motor,
    { torrent: { ...torrent, fileIdx: null } },
    fetcher,
  )
  assert.ok(guessed.endsWith('/2'))
  assert.equal(JSON.parse(calls[1].body).guessFileIdx, true)
})

await test('a torrent without the file, metadata or engine is unavailable, so another is tried', async () => {
  const create = `http://127.0.0.1:11471/${hash.toLowerCase()}/create`
  const torrent = { infoHash: hash, fileIdx: 4, trackers: [] }
  for (const answer of [
    () => json({ files: [{}] }),
    () => json({ error: 'no metadata' }, 504),
  ])
    await assert.rejects(
      openLocal(motor, { torrent }, loopback({ [create]: answer }).fetcher),
      TorrentUnavailable,
    )
  await assert.rejects(
    openLocal(motor, { torrent }, loopback({}).fetcher),
    TorrentUnavailable,
  )
  await assert.rejects(
    openLocal(
      motor,
      { torrent: { ...torrent, infoHash: 'x' } },
      loopback({}).fetcher,
    ),
    TorrentUnavailable,
  )
})

await test('closing playback drops the torrent; an HTTPS file goes through the Motor relay', async () => {
  const { fetcher, calls } = loopback({})
  closeLocal(
    motor,
    { torrent: { infoHash: hash, fileIdx: 0, trackers: [] } },
    fetcher,
  )
  assert.equal(
    calls[0].url,
    `http://127.0.0.1:11471/${hash.toLowerCase()}/remove`,
  )
  assert.equal(calls[0].init?.keepalive, true)

  const file = 'https://download.real-debrid.example/d/ABC/Film.mkv'
  assert.equal(
    await openLocal(motor, { url: file }),
    'http://127.0.0.1:11471/proxy/stream?d=' + encodeURIComponent(file),
  )
  await assert.rejects(
    openLocal(
      { base: 'http://127.0.0.1:11470/', kind: 'stremio', remux: true },
      { url: file },
    ),
    TorrentUnavailable,
  )
})

await test('a file the browser cannot open goes through the engine’s HLS remux, which closes with playback (#1940)', async () => {
  // A Motor of before the remux, or without its ffmpeg, says so.
  const found = await findLocalService(
    loopback({
      'http://127.0.0.1:11471/filmes': () =>
        json({ service: 'filmes-motor', ready: true }),
    }).fetcher,
  )
  assert.deepEqual(found, { ...motor, remux: false })

  const file = 'https://download.real-debrid.example/d/ABC/Film.DTS.mkv'
  const source = { remux: file, session: 'a1b2c3' }
  assert.equal(
    await openLocal(motor, source),
    'http://127.0.0.1:11471/hlsv2/a1b2c3/master.m3u8?mediaURL=' +
      encodeURIComponent(file),
  )
  await assert.rejects(
    openLocal({ ...motor, remux: false }, source),
    TorrentUnavailable,
  )
  const { fetcher, calls } = loopback({})
  closeLocal(motor, source, fetcher)
  assert.equal(calls[0].url, 'http://127.0.0.1:11471/hlsv2/a1b2c3')
  assert.equal(calls[0].init?.method, 'DELETE')
  assert.equal(calls[0].init?.keepalive, true)

  // The browser remembers it for the next play; a storage that throws is
  // a browser without it.
  const kept = new Map<string, string>()
  const storage = {
    getItem: (k: string) => kept.get(k) ?? null,
    setItem: (k: string, v: string) => void kept.set(k, v),
  }
  assert.equal(rememberedRemux(storage), false)
  rememberRemux(storage, true)
  assert.equal(rememberedRemux(storage), true)
  rememberRemux(storage, false)
  assert.equal(rememberedRemux(storage), false)
  const broken = {
    getItem: () => {
      throw new Error('denied')
    },
    setItem: () => {
      throw new Error('denied')
    },
  }
  rememberRemux(broken, true)
  assert.equal(rememberedRemux(broken), false)
})

await test('the page offers the installer for this computer, and none on a phone or a Mac', () => {
  const windows = motorInstallers(
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/142.0.0.0',
  )
  assert.deepEqual(
    windows.map((i) => i.label),
    ['Baixar para Windows'],
  )
  assert.match(
    windows[0].href,
    /\/releases\/download\/motor-v[\d.]+\/filmes-motor-windows-amd64\.msi$/,
  )
  assert.deepEqual(
    motorInstallers('Mozilla/5.0 (X11; Linux x86_64) Chrome/142.0.0.0').map(
      (i) => i.label,
    ),
    ['Baixar para Linux', 'Linux ARM'],
  )
  for (const agent of [
    'Mozilla/5.0 (Linux; Android 14; Pixel 8) Chrome/142.0.0.0 Mobile',
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605.1.15',
    // TVs whose browsers call themselves Linux.
    'Mozilla/5.0 (Web0S; Linux/SmartTV) Chrome/108.0.0.0 Safari/537.36',
    'Mozilla/5.0 (SMART-TV; LINUX; Tizen 7.0) Chrome/94.0.4606.31 Safari/537.36',
    'Mozilla/5.0 (X11; Linux armv7l) Chrome/110.0.0.0 Safari/537.36 CrKey/1.56',
    // One it does not know.
    'Mozilla/5.0 (PlayStation; PlayStation 5/9.00) Safari/605.1.15',
  ])
    assert.deepEqual(motorInstallers(agent), [])
  // An Android tablet that asks for the computer's site says Linux.
  assert.deepEqual(
    motorInstallers('Mozilla/5.0 (X11; Linux x86_64) Chrome/142.0.0.0', true),
    [],
  )
})

const WINDOWS = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/142.0.0.0'

await test('the Motor is offered until she says no or this browser finds it (#4919)', () => {
  const memory = () => {
    const kept = new Map<string, string>()
    return {
      getItem: (key: string) => kept.get(key) ?? null,
      setItem: (key: string, value: string) => void kept.set(key, value),
    }
  }
  const refusing = memory()
  assert.equal(offersMotor(refusing, WINDOWS), true)
  assert.equal(offersMotor(refusing, 'Mozilla/5.0 (Macintosh)'), false)
  declineMotor(refusing)
  assert.equal(offersMotor(refusing, WINDOWS), false)
  const installed = memory()
  rememberLocalService(installed, {
    base: 'http://127.0.0.1:11471/',
    kind: 'motor',
    remux: true,
  })
  assert.equal(offersMotor(installed, WINDOWS), false)
})

await test('an engine that refuses to say its speed is told of by the status, once and not at each question', async () => {
  const of = (file: string) => 'http://127.0.0.1:11471/' + file
  const [film, other] = ['a'.repeat(40), 'b'.repeat(40)]
  let status = 500
  const stats = () => json({ downloadSpeed: 70_000 }, status)
  const { fetcher } = loopback({
    [of(film + '/stats.json')]: stats,
    [of(other + '/stats.json')]: stats,
  })
  const refused: number[] = []
  const speed = torrentSpeeds((status) => refused.push(status), fetcher)
  for (let twice = 0; twice < 2; twice++)
    assert.equal(await speed(of(film + '/0')), 0)
  assert.deepEqual(refused, [500])
  assert.equal(await speed(of(other + '/0')), 0)
  status = 404
  assert.equal(await speed(of(other + '/0')), 0)
  assert.deepEqual(refused, [500, 500, 404])
  status = 200
  assert.equal(await speed(of(other + '/0')), 70_000)
})

await test('the Motor gives the frames it has so far of the file the player reads', async () => {
  const src = 'http://127.0.0.1:11471/' + hash.toLowerCase() + '/0'
  const sheet =
    'http://127.0.0.1:11471/filmes/thumbnails?src=' +
    encodeURIComponent(src) +
    '&duration=95.4'
  const { fetcher, calls } = loopback({
    [sheet]: () =>
      json({
        key: 'k1',
        interval: 10,
        count: 9,
        ready: [0, 4, 8],
        done: false,
      }),
  })
  const found = await seekThumbnails(motor, src, 95.4, fetcher)
  assert.deepEqual(found, {
    done: false,
    interval: 10,
    frames: [
      {
        url: 'http://127.0.0.1:11471/filmes/thumbnails/k1/0.jpg',
        startTime: 0,
      },
      {
        url: 'http://127.0.0.1:11471/filmes/thumbnails/k1/4.jpg',
        startTime: 40,
      },
      {
        url: 'http://127.0.0.1:11471/filmes/thumbnails/k1/8.jpg',
        startTime: 80,
      },
    ],
  })
  assert.equal(calls[0]?.init?.cache, 'no-store')
})

await test('without ffmpeg, or on Stremio’s service, there are no frames', async () => {
  const src = 'https://28.download.real-debrid.com/d/X/Film.mkv'
  const { fetcher, calls } = loopback({
    ['http://127.0.0.1:11471/filmes/thumbnails?src=' +
    encodeURIComponent(src) +
    '&duration=60']: () => json({ error: 'no ffmpeg' }, 501),
  })
  assert.equal(await seekThumbnails(motor, src, 60, fetcher), null)
  const stremio: LocalService = {
    base: 'http://127.0.0.1:11470/',
    kind: 'stremio',
    remux: true,
  }
  assert.equal(await seekThumbnails(stremio, src, 60, fetcher), null)
  assert.equal(calls.length, 1)
  // The service gone mid-film is no frames either, not an error.
  assert.equal(await seekThumbnails(motor, src, 61, fetcher), null)
})

await test('a Motor this browser found before is asked again, and nothing else', async () => {
  const store = new Map<string, string>()
  const storage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
  }
  const ready = () =>
    json({ service: 'filmes-motor', ready: true, remux: true })
  const { fetcher, calls } = loopback({
    'http://127.0.0.1:11471/filmes': ready,
  })
  // Never found here: the loopback is not asked (Chrome would ask the person).
  assert.equal(await knownLocalService(storage, fetcher), null)
  assert.equal(calls.length, 0)
  rememberLocalService(storage, motor)
  assert.deepEqual(await knownLocalService(storage, fetcher), motor)
  rememberLocalService(storage, { ...motor, kind: 'stremio' })
  assert.deepEqual(await knownLocalService(storage, fetcher), motor)
})

await test('the Motor gives the audio fingerprint of the file it reads once it has read it all', async () => {
  const src = 'https://28.download.real-debrid.com/d/X/Show.S01E02.mkv'
  const url =
    'http://127.0.0.1:11471/filmes/fingerprint?src=' + encodeURIComponent(src)
  let done = false
  const { fetcher, calls } = loopback({
    [url]: () => json(done ? { done, points: 'AQAAAA==' } : { done }),
  })
  assert.deepEqual(await audioFingerprint(motor, src, fetcher), {
    done: false,
    points: undefined,
  })
  done = true
  assert.deepEqual(await audioFingerprint(motor, src, fetcher), {
    done: true,
    points: 'AQAAAA==',
  })
  assert.equal(calls[0]?.init?.cache, 'no-store')
})

await test('a Motor without ffmpeg, an older one or Stremio’s service reads no fingerprint', async () => {
  const src = 'https://28.download.real-debrid.com/d/X/Show.S01E02.mkv'
  const { fetcher } = loopback({
    ['http://127.0.0.1:11471/filmes/fingerprint?src=' +
    encodeURIComponent(src)]: () => json({ error: 'no ffmpeg' }, 501),
  })
  assert.equal(await audioFingerprint(motor, src, fetcher), null)
  const stremio: LocalService = {
    base: 'http://127.0.0.1:11470/',
    kind: 'stremio',
    remux: false,
  }
  assert.equal(await audioFingerprint(stremio, src, fetcher), null)
})

await test('only a capable Motor can grant a native view and cancelled plays cannot use it', async () => {
  const path = motor.base + 'filmes/matroska'
  const media = 'https://example.invalid/show.mkv'
  const grant = 'A'.repeat(26)
  const stop = new AbortController()
  const capable = { ...motor, matroska: true as const }
  const reasons: string[] = []
  const open = (service: LocalService, fetcher: typeof fetch) =>
    nativeMatroska(
      service,
      media,
      stop.signal,
      (reason) => reasons.push(reason),
      fetcher,
    )
  const { fetcher, calls } = loopback({ [path]: () => new Response(grant) })
  assert.equal(await open(motor, fetcher), undefined)
  assert.equal(calls.length, 0)
  assert.equal(await open(capable, fetcher), path + '/' + grant)
  assert.equal(calls[0]?.body, JSON.stringify({ url: media }))
  assert.equal(await open(capable, async () => new Response('bad')), undefined)
  assert.equal(await open(capable, async () => json({}, 422)), undefined)
  assert.deepEqual(reasons, ['motor_invalid', 'motor_refused'])
  await assert.rejects(
    open(capable, async () => {
      stop.abort()
      return new Response(grant)
    }),
    { name: 'AbortError' },
  )
})
