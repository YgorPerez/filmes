import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { finderClient } from './client.ts'
import { playbackLinks, readHandoff } from './handoff.ts'

await test('a paired viewer opens their first populated shelf with their playback preferences', async () => {
  const film = { id: 'tt9000102', title: 'Sal e Ferrugem' }
  const profile = {
    person: 'bruno',
    name: 'Bruno',
    playbackProfile: {
      preferredAudioLanguage: 'pt-BR',
      fallbackAudioLanguage: 'en',
      subtitleLanguage: 'pt-BR',
      subtitlesOnlyWhenAudioDiffers: true,
      subtitleSize: 'small',
      subtitleStyle: 'yellow',
    },
  }
  const client = finderClient(async (path, body) => {
    if (path === 'perfis') return { profiles: [profile] }
    if (path === 'prateleiras' && body?.person === 'bruno')
      return {
        shelves: [
          { title: 'Vazia', films: [] },
          { title: 'Para você', films: [film] },
        ],
      }
    throw new Error('Unexpected device request')
  })
  const [viewer] = await client.profiles()
  assert.deepEqual(viewer, profile)
  assert.deepEqual(await client.shelf(viewer.person), {
    title: 'Para você',
    films: [film],
  })
})

await test('a controller waits for the player, never retries and forgets stale state', async () => {
  const { liveController } = await import('./live.ts')
  let now = 0
  const sent: object[] = []
  const remote = liveController(
    (frame) => sent.push(frame),
    () => now,
  )
  remote.command('pause')
  assert.deepEqual(sent, [])
  remote.receive({
    type: 'state',
    nonce: 'first',
    position: 2000,
    duration: 10000,
    film: 'tt9000102',
    playing: true,
  })
  remote.command('seek', 3000)
  remote.command('pause')
  assert.deepEqual(sent, [{ type: 'seek', nonce: 'first', position: 3000 }])
  remote.receive({
    type: 'state',
    nonce: 'second',
    position: 2880,
    duration: 10000,
    film: 'tt9000102',
    playing: true,
  })
  assert.equal(remote.state()?.position, 2880)
  now += 11000
  remote.command('play')
  assert.equal(remote.state(), undefined)
  assert.equal(sent.length, 1)
})

await test('a ready TV accepts one film selection and disconnect clears permission', async () => {
  const { liveController } = await import('./live.ts')
  const sent: object[] = []
  const remote = liveController((frame) => sent.push(frame))
  remote.receive({ type: 'ready', nonce: 'first' })
  remote.start('tt9000102')
  remote.start('tt9000103')
  remote.receive({ type: 'ready', nonce: 'second' })
  remote.receive({ type: 'closed' })
  remote.start('tt9000103')
  assert.deepEqual(sent, [{ type: 'start', film: 'tt9000102', nonce: 'first' }])
})

await test('returning from Google keeps the code until approval and opens the chosen Casa', async () => {
  let approved = false
  const client = finderClient(async (action) => {
    if (action === 'codigo')
      return {
        code: 'ABCDEFGH',
        url: 'https://finder.example/tv?codigo=ABCDEFGH&celular=sim',
      }
    if (action === 'token') return approved ? {} : { status: 'pending' }
    if (action === 'perfis' && approved)
      return {
        household: 'casa-do-bruno',
        profiles: [{ person: 'bruno', name: 'Bruno' }],
      }
    throw Object.assign(new Error('Pair this device'), { code: 'pair' })
  })
  const start = await client.home()
  assert.equal(start.kind, 'pair')
  assert.equal(
    start.url,
    'https://finder.example/tv?codigo=ABCDEFGH&celular=sim',
  )
  assert.deepEqual(await client.resume(start), start)
  approved = true
  assert.deepEqual(await client.resume(start), {
    kind: 'profiles',
    household: 'casa-do-bruno',
    profiles: [{ person: 'bruno', name: 'Bruno' }],
  })
})

await test('returning after expiry offers a fresh challenge', async () => {
  const client = finderClient(async (action) => {
    if (action === 'codigo')
      return {
        code: 'BCDEFGHJ',
        url: 'https://finder.example/tv?codigo=BCDEFGHJ&celular=sim',
      }
    throw Object.assign(new Error('Pair this device'), { code: 'pair' })
  })
  const next = await client.resume({
    kind: 'pair',
    code: 'ABCDEFGH',
    url: 'https://finder.example/tv?codigo=ABCDEFGH&celular=sim',
  })
  assert.equal(next.kind, 'pair')
  assert.equal(next.code, 'BCDEFGHJ')
})

await test('a viewer can find a show, get no matches or retry a failed search', async () => {
  const show = { id: 'tt9050701', title: 'Vila Serena', kind: 'show' }
  const client = finderClient(async (action, body) => {
    assert.equal(action, 'buscar')
    assert.equal(body?.person, 'bruno')
    if (body?.query === 'offline') throw new Error('offline')
    return { films: body?.query === 'Vila' ? [show] : [] }
  })
  assert.deepEqual(await client.search('bruno', ' Vila '), [show])
  assert.deepEqual(await client.search('bruno', 'zzzz'), [])
  await assert.rejects(client.search('bruno', 'offline'), /offline/)
})

await test('Android opens only a Finder title or complete episode, never a supplied media URL', async () => {
  assert.deepEqual(readHandoff('finder://play/tt9000102'), {
    film: 'tt9000102',
  })
  assert.deepEqual(readHandoff('finder://play/tt9000102/2/7'), {
    film: 'tt9000102',
    season: 2,
    episode: 7,
  })
  for (const tail of [
    '/2',
    '/0/7',
    '/2/0',
    '?url=https://example.org',
    '#extra',
  ])
    assert.equal(readHandoff('finder://play/tt9000102' + tail), null)
})

await test('Android hands Finder the episode id and VLC only the authorized clip', async () => {
  const links = playbackLinks(
    { film: 'tt9000102', season: 2, episode: 7 },
    'https://media.example/clip.webm?signature=123',
    'Android',
    'https://finder.temestudo.cloud/filme/tt9000102',
  )
  assert.equal(
    links[0].href,
    'intent://play/tt9000102/2/7#Intent;scheme=finder;package=cloud.temestudo.finder;S.browser_fallback_url=https%3A%2F%2Ffinder.temestudo.cloud%2Ffilme%2Ftt9000102%23player;end',
  )
  assert.match(
    links[1].href,
    /^intent:\/\/media.example\/clip.webm\?signature=123#Intent;scheme=https;type=video\/\*;package=org.videolan.vlc;/,
  )
})
