import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { finderClient } from './client.ts'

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

await test('a phone with downloads starts at local profiles without contacting Finder', async () => {
  const profiles = [{ person: 'bruno', name: 'Bruno' }]
  const client = finderClient(async (action) => {
    if (action === 'downloads') return profiles
    throw new Error('No connection')
  })
  assert.deepEqual(await client.startPhone(), { kind: 'downloads', profiles })
})

await test('opening a local profile only lists films saved for that person', async () => {
  const film = { id: 'tt9000102', title: 'Sal e Ferrugem', quality: 720 }
  const client = finderClient(async (action, body) => {
    if (action === 'downloads') return body?.person === 'bruno' ? [film] : []
    throw new Error('Offline')
  })
  assert.deepEqual(await client.library('bruno'), [film])
  assert.deepEqual(await client.library('iara'), [])
})

await test('the selected resolution uses Wi-Fi unless the viewer explicitly allows cellular', async () => {
  const film = { id: 'tt9000102', title: 'Sal e Ferrugem', quality: 720 }
  const profile = { person: 'bruno', name: 'Bruno' }
  const client = finderClient(async (action, body) => {
    assert.equal(action, 'download')
    return body
  })
  const request = { ...film, ...profile, household: 'casa-do-bruno' }
  assert.deepEqual(await client.download(request), {
    ...request,
    cellular: false,
  })
  assert.deepEqual(await client.download(request, true), {
    ...request,
    cellular: true,
  })
})

await test('a revoked phone still offers local playback before another account can pair', async () => {
  const profiles = [{ person: 'bruno', name: 'Bruno' }]
  const client = finderClient(async (action) => {
    if (action === 'downloads') return profiles
    if (action === 'perfis')
      throw Object.assign(new Error('Revoked'), { code: 'pair' })
    throw new Error('Unexpected pairing')
  })
  assert.deepEqual(await client.onlinePhone(), {
    kind: 'downloads',
    profiles,
    revoked: true,
  })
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

await test('a viewer can open the series shelf and choose a season by its catalog number', async () => {
  const show = { kind: 'show', id: 'tt9050701', title: 'Vila Serena' }
  const episode = {
    season: 2,
    number: 1,
    episode: 'tt9050713',
    code: 'T2E1',
    title: 'Inverno',
  }
  const client = finderClient(async (action, body) => {
    if (body?.person !== 'iara') throw new Error('Wrong profile')
    if (action === 'prateleiras')
      return {
        shelves: [
          { title: 'Para você', films: [{ id: 'tt9000301' }] },
          { title: 'Séries para você', films: [show] },
        ],
      }
    if (action === 'episodios' && body.show === show.id)
      return { show: show.id, episodes: [episode] }
    throw new Error('Unexpected device request')
  })
  assert.deepEqual((await client.shelf('iara'))?.series, [show])
  assert.deepEqual(await client.seasons('iara', show.id), [
    { number: 2, episodes: [episode] },
  ])
})

await test('only unambiguous episode numbers can reach the resolver', async () => {
  const show = 'tt9050701'
  const first = { episode: 'tt9050713', season: 2, number: 1 }
  const adjacent = { episode: 'tt9050714', season: 2, number: 2 }
  const previous = { episode: 'tt9050702', season: 1, number: 1 }
  const client = finderClient(async () => ({
    show,
    episodes: [
      previous,
      first,
      adjacent,
      { ...first, episode: 'tt9050799' },
      adjacent,
    ],
  }))
  assert.deepEqual(await client.seasons('iara', show), [
    { number: 1, episodes: [previous] },
    { number: 2, episodes: [adjacent] },
  ])
})

await test('the picker queues an episode or its season for the chosen profile', async () => {
  const show = { id: 'tt9050701', title: 'Vila Serena' }
  const profile = { person: 'bruno', name: 'Bruno', household: 'casa-do-bruno' }
  const episodes = [
    {
      episode: 'tt9050713',
      season: 2,
      number: 1,
      code: 'T2E1',
      title: 'Inverno',
    },
    {
      episode: 'tt9050714',
      season: 2,
      number: 2,
      code: 'T2E2',
      title: 'O Farol',
    },
  ]
  const client = finderClient(async (action, body) => {
    if (action === 'episodios') return { show: show.id, episodes }
    assert.equal(action, 'download')
    return body
  })
  const [season] = await client.seasons(profile.person, show.id)
  const first = {
    id: 'tt9050713',
    season: 2,
    number: 1,
    title: 'Vila Serena · T2E1 · Inverno',
  }
  const second = {
    id: 'tt9050714',
    season: 2,
    number: 2,
    title: 'Vila Serena · T2E2 · O Farol',
  }
  assert.deepEqual(
    await client.downloadEpisodes(profile, show, season.episodes, 720),
    {
      ...profile,
      show: show.id,
      quality: 720,
      cellular: false,
      episodes: [first, second],
    },
  )
  assert.deepEqual(
    await client.downloadEpisodes(
      profile,
      show,
      [season.episodes[1]],
      1080,
      true,
    ),
    {
      ...profile,
      show: show.id,
      quality: 1080,
      cellular: true,
      episodes: [second],
    },
  )
})
