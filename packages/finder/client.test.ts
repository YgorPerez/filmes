import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import type { Filters } from './discovery.ts'
import {
  downloadReceiver,
  finderClient,
  chooseViewer,
  type Profile,
  type Home,
  downloadPlace,
  phoneAction,
  afterViewing,
  updateLibrary,
  downloading,
  type DownloadEvent,
  freeSpaceText,
  libraryGroups,
  discoveryViewers,
  screenNavigation,
  pairingWatch,
  childRating,
  childDescription,
  sessionFollow,
} from './client.ts'
import {
  appLink,
  playbackLinks,
  readHandoff,
  handoffViewing,
  viewingFromTv,
  listenHandoff,
  playbackTarget,
  viewingSelection,
  pairedPhoneLink,
  returnToPhone,
  continuationLink,
  continuationPlace,
  targetViewing,
} from './handoff.ts'
import { PAGE_LIMIT_MS } from './page-read.ts'

const profile = {
  person: 'bruno',
  name: 'Bruno',
  playbackProfile: {
    preferredAudioLanguage: 'pt-BR',
    fallbackAudioLanguage: 'en',
    subtitleLanguage: 'pt-BR',
    subtitleFallbacks: [],
    autoplay: true,
    autoSkip: false,
    maxResolution: 0,
    subtitlesOnlyWhenAudioDiffers: true,
    subtitleSize: 'small',
    subtitleStyle: 'yellow',
    subtitleAutosync: true,
    subtitleEdge: 'outline',
    subtitleBackground: 0,
    subtitleFont: 'sans',
    subtitlePosition: 'bottom',
  },
}

await test('a paired viewer opens their first populated shelf with their playback preferences', async () => {
  const film = { id: 'tt9000102', title: 'Sal e Ferrugem' }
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
    home: {
      shelves: [
        { title: 'Vazia', films: [] },
        { title: 'Para você', films: [film] },
      ],
    },
  })
})

await test('a new viewer gets the setup invitation alongside titles, including an empty catalog', async () => {
  for (const films of [[], [{ id: 'tt9000102', title: 'Sal e Ferrugem' }]]) {
    const shelves = [{ slug: 'para-voce', title: 'Filmes do catálogo', films }]
    const client = finderClient(async () => ({ invite: true, shelves }))
    const shelf = await client.shelf('nova')
    assert.deepEqual(shelf?.home, { invite: true, shelves })
    assert.deepEqual(shelf?.films, films)
  }
})

await test('the title behind a face is its name and picture, or nothing (#3971)', async () => {
  const answers: Record<string, unknown> = {
    iara: { title: 'Maré Baixa', backdrop: 'https://image.tmdb.org/a.jpg' },
    bruno: {},
  }
  const { titleBehind } = finderClient(async (action, body) => {
    assert.equal(action, 'perfil-fundo')
    return answers[String(body?.person)]
  })
  assert.deepEqual(await titleBehind('iara'), answers.iara)
  assert.equal(await titleBehind('bruno'), null)
})

await test('a controller waits for the player, never retries and forgets stale state', async () => {
  const { liveController } = await import('./live.ts')
  let now = 0
  const sent: object[] = []
  const remote = liveController(
    (frame) => sent.push(frame),
    () => now,
  )
  remote.command(remote.state(), 'pause')
  assert.deepEqual(sent, [])
  remote.receive({
    type: 'state',
    nonce: 'first',
    position: 2000,
    duration: 10000,
    film: 'tt9000102',
    playing: true,
  })
  remote.command(remote.state(), 'seek', 3000)
  remote.command(remote.state(), 'pause')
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
  remote.command(remote.state(), 'play')
  assert.equal(remote.state(), undefined)
  assert.equal(sent.length, 1)
})

await test('a ready TV accepts one film selection and disconnect clears permission', async () => {
  const { liveController } = await import('./live.ts')
  const sent: object[] = []
  const remote = liveController((frame) => sent.push(frame))
  remote.receive({ type: 'ready', nonce: 'first' })
  remote.cast({ film: 'tt9000102' })
  remote.cast({ film: 'tt9000103' })
  remote.receive({ type: 'ready', nonce: 'second' })
  remote.receive({ type: 'closed' })
  remote.cast({ film: 'tt9000103' })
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
  const start = await client.challenge()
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

await test('the pairing moves on alone once approved, asking one question at a time', async () => {
  const pair = {
    kind: 'pair' as const,
    code: 'ABCDEFGH',
    url: 'https://finder.example/tv?codigo=ABCDEFGH',
  }
  const home = {
    kind: 'profiles' as const,
    household: 'casa-do-bruno',
    profiles: [],
  }
  let approved = false
  let questions = 0
  const moves: unknown[] = []
  const watch = pairingWatch(
    pair,
    async (current) => {
      questions++
      return approved ? home : current
    },
    (next) => moves.push(next),
    () => undefined,
  )
  await watch.check()
  assert.deepEqual(moves, [])
  approved = true
  await Promise.all([watch.check(), watch.check()])
  assert.equal(questions, 2)
  assert.deepEqual(moves, [home])
  await watch.check()
  assert.equal(questions, 2)
})

await test('a stopped or offline pairing watch moves nowhere', async () => {
  const pair = {
    kind: 'pair' as const,
    code: 'ABCDEFGH',
    url: 'https://finder.example/tv?codigo=ABCDEFGH',
  }
  const moves: unknown[] = []
  const offline = pairingWatch(
    pair,
    () => Promise.reject(new Error('offline')),
    (next) => moves.push(next),
    () => undefined,
  )
  await offline.check()
  const stopped = pairingWatch(
    pair,
    async () => ({ kind: 'login' }),
    (next) => moves.push(next),
    () => undefined,
  )
  stopped.stop()
  await stopped.check()
  assert.deepEqual(moves, [])
})

await test('the pairing screen keeps the screen awake until it changes', async () => {
  const pair = {
    kind: 'pair' as const,
    code: 'ABCDEFGH',
    url: 'https://finder.example/tv?codigo=ABCDEFGH',
  }
  const fresh = { ...pair, code: 'JKLMNPQR' }
  const home = {
    kind: 'profiles' as const,
    household: 'casa-do-bruno',
    profiles: [],
  }
  const watchUntil = (next: Home | null) => {
    const screen: boolean[] = []
    const watch = pairingWatch(
      pair,
      async (current) => next ?? current,
      () => undefined,
      (on) => screen.push(on),
    )
    return { watch, screen }
  }
  const pending = watchUntil(null)
  await pending.watch.check()
  assert.deepEqual(pending.screen, [true])
  const signedIn = watchUntil(home)
  await signedIn.watch.check()
  signedIn.watch.stop()
  assert.deepEqual(signedIn.screen, [true, false])
  const newCode = watchUntil(fresh)
  await newCode.watch.check()
  assert.deepEqual(newCode.screen, [true, false])
  const back = watchUntil(null)
  back.watch.stop()
  back.watch.stop()
  await back.watch.check()
  assert.deepEqual(back.screen, [true, false])
})

await test('the connected phone goes back to the Finder app from the browser', () => {
  const page = 'https://finder.example/casas/casa-do-bruno?feito=celular'
  assert.equal(
    pairedPhoneLink('Mozilla/5.0 (Linux; Android 14; Pixel 8)', page),
    'intent://conectado#Intent;scheme=finder;S.browser_fallback_url=' +
      encodeURIComponent(page + '#voltar-ao-finder') +
      ';end',
  )
  const launches: string[] = []
  const location = { hash: '', assign: (url: string) => launches.push(url) }
  const browser = {
    location,
    history: {
      replaceState(_: unknown, __: string, hash: string) {
        location.hash = hash
      },
    },
  } as unknown as Window
  const link = pairedPhoneLink('Android', page)!
  returnToPhone(link, browser)
  returnToPhone(link, browser)
  assert.deepEqual(launches, [link])
  assert.equal(location.hash, '#voltar-ao-finder')
  assert.equal(pairedPhoneLink('Mozilla/5.0 (X11; Linux x86_64)', page), null)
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

/** A TV before its Casa: each QR is a new code, spent by `approve` or
 * `expire`. */
function unpairedTv() {
  let asked = 0
  let signedIn = false
  let state: 'pending' | 'expired' | 'busy' = 'pending'
  const client = finderClient(async (action) => {
    if (action === 'codigo') {
      if (state === 'busy')
        throw Object.assign(new Error(), { code: 'offline' })
      const code = 'ABCDEFGH'[asked]!.repeat(8)
      asked++
      state = 'pending'
      return { code, url: 'https://finder.example/tv?codigo=' + code, qr: code }
    }
    if (action === 'token' && state === 'pending') return { status: 'pending' }
    if (action === 'entrar') {
      signedIn = true
      return {}
    }
    if (action === 'perfis' && signedIn)
      return { household: 'casa-do-bruno', profiles: [] }
    throw Object.assign(new Error('Pair this device'), { code: 'pair' })
  })
  return {
    client,
    asked: () => asked,
    set: (next: typeof state) => (state = next),
    leave: () => (signedIn = false),
  }
}

await test('the TV opens on its QR and keeps the same one until it expires', async () => {
  const tv = unpairedTv()
  const first = await tv.client.entrance({ kind: 'login' })
  assert.equal(first.kind, 'pair')
  // Back from the password, from Downloads, or a page drawn again.
  assert.deepEqual(await tv.client.entrance({ kind: 'login' }), first)
  assert.deepEqual(await tv.client.challenge(), first)
  assert.deepEqual(await tv.client.resume(first), first)
  assert.equal(tv.asked(), 1)
  tv.set('expired')
  const second = await tv.client.resume(first)
  assert.equal(second.kind, 'pair')
  assert.notDeepEqual(second, first)
  assert.deepEqual(await tv.client.challenge(), second)
  assert.equal(tv.asked(), 2)
})

await test('two ways in at once ask for one QR', async () => {
  const tv = unpairedTv()
  const [one, two] = await Promise.all([
    tv.client.entrance({ kind: 'login' }),
    tv.client.entrance({ kind: 'login' }),
  ])
  assert.deepEqual(one, two)
  assert.equal(tv.asked(), 1)
})

await test('without a QR the TV still opens on the password, and says so', async () => {
  const tv = unpairedTv()
  tv.set('busy')
  assert.deepEqual(await tv.client.entrance({ kind: 'login' }), {
    kind: 'login',
    from: 'pair',
    noQr: true,
  })
  // A later try is not stuck on the failure.
  tv.set('pending')
  assert.equal((await tv.client.challenge()).kind, 'pair')
})

await test('a server that says nothing about the QR leaves time for the password in the page limit', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  let asked = 0
  let answer: ((codigo: object) => void) | undefined
  const client = finderClient((action) => {
    assert.equal(action, 'codigo')
    asked++
    return new Promise((resolve) => (answer = resolve))
  })
  const entrance = client.entrance({ kind: 'login' })
  t.mock.timers.tick(PAGE_LIMIT_MS / 2)
  assert.deepEqual(await entrance, { kind: 'login', from: 'pair', noQr: true })
  // Asking makes a code: the late one is hers, and nothing asks again.
  answer?.({ code: 'ABCDEFGH', url: 'https://finder.example/tv', qr: 'qr' })
  assert.equal((await client.entrance({ kind: 'login' })).kind, 'pair')
  assert.equal(asked, 1)
})

await test('a refused password stays on the form, and Downloads goes back to the QR', async () => {
  const tv = unpairedTv()
  const refused = { kind: 'login', refused: true } as const
  assert.deepEqual(await tv.client.entrance(refused), refused)
  const back = await tv.client.entrance({ kind: 'login', from: 'downloads' })
  assert.equal(back.kind === 'pair' && back.from, 'downloads')
})

await test('a QR is not offered again after the TV entered by the password', async () => {
  const tv = unpairedTv()
  await tv.client.challenge()
  await tv.client.signIn('sala-azul', 'uma senha comprida')
  tv.leave()
  await tv.client.entrance({ kind: 'login' })
  assert.equal(tv.asked(), 2)
})

await test('a download says Continuar for the film or the episode she left halfway (#2885)', () => {
  const unfinished = [
    { id: 'tt9000101', title: 'O Farol de Areia', position: 60000 },
    {
      id: 'tt9000701',
      title: 'Vila Serena',
      position: 90000,
      episode: {
        episode: 'tt9000702',
        season: 2,
        number: 3,
        code: 'T2E3',
        title: 'O sino',
      },
      places: { tt9000704: 30000 },
    },
    // The next episode, not begun.
    {
      id: 'tt9000801',
      title: 'Cais',
      position: 0,
      episode: {
        episode: 'tt9000802',
        season: 1,
        number: 2,
        code: 'T1E2',
        title: 'A balsa',
      },
    },
  ]
  const place = (id: string, position?: number) =>
    downloadPlace({ id, position }, unfinished)
  assert.equal(place('tt9000702'), 90000)
  // Another episode of the series keeps its own (#3993).
  assert.equal(place('tt9000704'), 30000)
  assert.equal(place('tt9000703'), 0)
  assert.equal(place('tt9000802'), 0)
  assert.equal(downloadPlace({ id: 'tt9000702' }, undefined), 0)
  // What this device played is newer than her shelves, which offline never
  // hear of it (#2918): stopped, or seen to the end.
  assert.equal(downloadPlace({ id: 'tt9000102', position: 1200 }, []), 1200)
  assert.equal(place('tt9000702', 4000), 4000)
  assert.equal(place('tt9000702', 0), 0)
})

await test('the film offers the last native position and quality only to its viewer', () => {
  const state = {
    person: 'bruno',
    film: 'tt9000102',
    position: 72000,
    resolution: 480,
  }
  assert.equal(phoneAction(state, 'bruno', state.film).stopped, true)
  assert.equal(phoneAction(state, 'bruno', state.film, []).stopped, false)
  assert.equal(phoneAction(state, 'lara', state.film).stopped, false)
  assert.equal(
    phoneAction(state, 'bruno', state.film).label,
    'Continuar de 1:12 · 480p',
  )
  assert.equal(
    phoneAction(state, 'bruno', state.film, [
      { id: state.film, title: 'Sal e Ferrugem', position: 12000 },
    ]).label,
    'Continuar de 0:12 · 480p',
  )
  assert.equal(
    phoneAction(state, 'bruno', state.film, []).label,
    'Assistir neste celular',
  )
  assert.equal(
    phoneAction(state, 'lara', state.film).label,
    'Assistir neste celular',
  )
  assert.equal(
    phoneAction(state, 'bruno', 'tt9000103').label,
    'Assistir neste celular',
  )
  assert.equal(
    phoneAction({ ...state, position: 0 }, 'bruno', state.film).label,
    'Assistir neste celular',
  )
})

await test('the offline library separates seasons, series with the same title and standalone films', async () => {
  const first = {
    id: 'a',
    title: 'Vila Serena · T1E1',
    show: 'show',
    season: 1,
    number: 1,
    quality: 720,
  }
  const second = {
    ...first,
    id: 'b',
    number: 2,
    title: 'Vila Serena · T1E2',
    progress: 'queued',
  }
  const next = { ...first, id: 'c', season: 2, title: 'Vila Serena · T2E1' }
  const other = { ...first, id: 'd', show: 'other' }
  const film = { id: 'e', title: 'Luz', quality: 720 }
  const groups = libraryGroups([first, second, next, other, film])
  assert.deepEqual(
    [...groups.values()],
    [
      { heading: 'Vila Serena · Temporada 1', items: [first, second] },
      { heading: 'Vila Serena · Temporada 2', items: [next] },
      { heading: 'Vila Serena · Temporada 1', items: [other] },
      { items: [film] },
    ],
  )
  const client = finderClient(async (action, body) => {
    assert.equal(action, 'download')
    return body
  })
  assert.deepEqual(await client.discardDownload('bruno', second.id, false), {
    person: 'bruno',
    discard: 'b',
    saved: false,
  })
  assert.deepEqual(await client.discardDownload('bruno', first.id, true), {
    person: 'bruno',
    discard: 'a',
    saved: true,
  })
})

await test('an online phone with downloads starts at its Casa, not at the downloads', async () => {
  const client = finderClient(async (action) => {
    if (action === 'downloads') return [{ person: 'bruno', name: 'Bruno' }]
    return { household: 'casa', profiles: [] }
  })
  assert.equal((await client.startPhone()).kind, 'profiles')
})

await test('download availability distinguishes inaccessible storage from insufficient space', async () => {
  const client = (available: number) =>
    finderClient(async (action) => {
      assert.equal(action, 'download-space')
      return { available }
    })
  assert.equal(await client(-1).downloadSpace(), 'unsupported')
  assert.equal(await client(1024).downloadSpace(), 'full')
  assert.equal(await client(500000000).downloadSpace(), 500000000)
})

await test('the room left reads in GB from 1 GB up, rounded down', () => {
  assert.equal(freeSpaceText(48_000_000_000), '48 GB livres')
  assert.equal(freeSpaceText(1_590_000_000), '1,5 GB livres')
  assert.equal(freeSpaceText(1_000_000_000), '1 GB livres')
  assert.equal(freeSpaceText(999_999_999), '999 MB livres')
})

await test('an offline phone with downloads starts at local profiles, listed without the server', async () => {
  const profiles = [{ person: 'bruno', name: 'Bruno' }]
  const client = finderClient(async (action, body) => {
    if (action === 'downloads' && body?.kept) return profiles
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
  const request = { ...film, household: 'casa-do-bruno' }
  assert.deepEqual(await client.download(request, [profile]), {
    ...request,
    ...profile,
    cellular: false,
  })
  assert.deepEqual(await client.download(request, [profile], true), {
    ...request,
    ...profile,
    cellular: true,
  })
})

await test('a group download belongs only to the first selected profile', async () => {
  const film = { id: 'tt9000102', title: 'Sal e Ferrugem', quality: 720 }
  const viewers = [
    { person: 'iara', name: 'Iara' },
    { person: 'bruno', name: 'Bruno' },
  ]
  const client = finderClient(async (action, body) => {
    assert.equal(action, 'download')
    return body
  })
  const request = { ...film, household: 'casa-do-bruno' }
  assert.deepEqual(await client.download(request, viewers), {
    ...request,
    ...viewers[0],
    cellular: false,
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

await test('a Casa no admin let play comes home without playback; one that plays says nothing', async () => {
  const profiles = [{ person: 'bruno', name: 'Bruno' }]
  const home = (playback: boolean) =>
    finderClient(async () => ({ household: 'casa', profiles, playback })).home()
  assert.deepEqual(await home(false), {
    kind: 'profiles',
    household: 'casa',
    profiles,
    playback: false,
  })
  assert.equal('playback' in (await home(true)), false)
})

await test('the Termos de reprodução come home while a profile has to accept them, and the profile accepts', async () => {
  const profiles = [{ person: 'bruno', name: 'Bruno' }]
  const terms = {
    version: 1,
    title: 'Antes de assistir',
    text: ['Você responde pelo que assiste.'],
    pending: ['bruno'],
  }
  const sent: [string, unknown][] = []
  const client = finderClient(async (action, body) => {
    sent.push([action, body])
    return { household: 'casa', profiles, playback: true, playbackTerms: terms }
  })
  assert.deepEqual((await client.home()) as unknown, {
    kind: 'profiles',
    household: 'casa',
    profiles,
    playbackTerms: terms,
  })
  await client.acceptPlaybackTerms('casa', 'bruno', 1)
  assert.deepEqual(sent.at(-1), [
    'termos-reproducao',
    { household: 'casa', person: 'bruno', version: 1 },
  ])
  const partial = finderClient(async () => ({
    household: 'casa',
    profiles,
    playbackTerms: { ...terms, text: 'not a list' },
  }))
  assert.equal('playbackTerms' in (await partial.home()), false)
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

await test('additional nonempty shelves keep their order and cast titles', async () => {
  const film = {
    id: 'tt9000102',
    title: 'Maré Baixa',
    backdrop: 'https://fixture.test/art.jpg',
  }
  const more = [
    { title: 'Da sua lista', films: [film] },
    { title: 'Clássicos', films: [{ id: 'tt9000103', title: 'Fim' }] },
  ]
  const client = finderClient(async () => ({
    shelves: [
      { title: 'Para você', films: [{ id: 'tt9000101', title: 'Outro' }] },
      { title: 'Vazia', films: [] },
      ...more,
    ],
  }))
  const shelf = await client.shelf('bruno')
  assert.ok(shelf)
  assert.deepEqual(shelf.rows, more)
  assert.deepEqual(afterViewing({ shelf }, film.id)?.film, film)
})

await test('the active profile can continue films without losing the regular shelf', async () => {
  const film = { id: 'tt9000102', title: 'Sal e Ferrugem', position: 15000 }
  const show = { kind: 'show', id: 'tt9050701', title: 'Vila Serena' }
  const client = finderClient(async (_, body) => ({
    unfinished: body?.person === 'bruno' ? [film] : [],
    shelves: [
      { title: 'Para você', films: [{ id: 'tt9000101', title: 'Outro' }] },
      { title: 'Séries para você', films: [show] },
    ],
  }))
  const shelf = await client.shelf('bruno')
  assert.equal(shelf?.title, 'Para você')
  assert.ok(shelf)
  assert.deepEqual(shelf.unfinished, [film])
  assert.equal(afterViewing({ shelf }, film.id)?.film, film)
  assert.deepEqual(shelf?.series, [show])
  assert.deepEqual((await client.shelf('iara'))?.unfinished, [])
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

await test('Continuar no app links name only the held place, never media or credentials', () => {
  const id = 'Ab3_-'.repeat(6) + 'xy'
  const page = 'https://finder.temestudo.cloud/serie/tt9000102'
  const link = continuationLink(
    { film: 'tt9000102', season: 2, episode: 7 },
    id,
    page,
  )
  assert.equal(
    link,
    `intent://play/tt9000102/2/7?continuar=${id}#Intent;scheme=finder;package=cloud.temestudo.finder;S.browser_fallback_url=${encodeURIComponent(page + '#player')};end`,
  )
  assert.deepEqual(readHandoff(`finder://play/tt9000102/2/7?continuar=${id}`), {
    film: 'tt9000102',
    handoff: id,
    season: 2,
    episode: 7,
  })
  assert.deepEqual(readHandoff(`finder://play/tt9000102?continuar=${id}`), {
    film: 'tt9000102',
    handoff: id,
  })
  for (const tail of [
    '?continuar=short',
    `?continuar=${id}&url=https://example.org`,
    `?token=${id}`,
  ])
    assert.equal(readHandoff('finder://play/tt9000102' + tail), null)
  assert.deepEqual(
    continuationPlace({
      position: 754000,
      subtitleUrl: 'https://finder.temestudo.cloud/api/legendas/a.vtt',
      subtitles: null,
      audio: 'de',
    }),
    { position: 754000, paused: false, subtitles: null, audio: 'de' },
  )
})

await test('the app restores the held place for the confirmed profile, once', async () => {
  const handoff = 'h'.repeat(32)
  const asked: unknown[] = []
  const answer = (taken: object) =>
    finderClient(async (action, body) => {
      assert.equal(action, 'retomar')
      asked.push(body)
      return taken
    })
  const opened = await targetViewing(
    { film: 'tt9000102', handoff },
    'casa',
    [profile],
    answer({ audio: 'de', position: 754000, paused: true, subtitles: null }),
  )
  assert.deepEqual(asked, [{ person: 'bruno', handoff }])
  assert.equal(opened.notice, undefined)
  assert.deepEqual(opened.viewing, {
    film: 'tt9000102',
    household: 'casa',
    attendees: ['bruno'],
    chooser: 'bruno',
    films: [],
    playbackProfile: {
      ...profile.playbackProfile,
      preferredAudioLanguage: 'de',
      // What she was hearing leads the list she had (#3937).
      audioLanguages: ['de', 'pt-BR', 'en'],
    },
    resume: { position: 754000, paused: true, subtitlesOff: true },
  })
  const subtitled = await targetViewing(
    { film: 'tt9000102', handoff },
    'casa',
    [profile],
    answer({ position: 5000, paused: false, subtitles: 'en' }),
  )
  assert.equal(
    (subtitled.viewing as { playbackProfile: { subtitleLanguage: string } })
      .playbackProfile.subtitleLanguage,
    'en',
  )
  // An expired continuation still opens the title from its saved position.
  const expired = await targetViewing(
    { film: 'tt9000102', handoff },
    'casa',
    [profile],
    answer({ error: 'expired' }),
  )
  assert.equal(expired.viewing?.film, 'tt9000102')
  assert.ok(!('resume' in (expired.viewing ?? {})))
  assert.match(expired.notice ?? '', /expirou/)
  assert.equal(expired.keep, false)
  // Another profile keeps it for the right one; another Casa opens nothing.
  const other = await targetViewing(
    { film: 'tt9000102', handoff },
    'casa',
    [profile],
    answer({ error: 'other_profile', person: 'iara' }),
  )
  assert.equal(other.viewing, null)
  assert.equal(other.keep, true)
  const foreign = await targetViewing(
    { film: 'tt9000102', handoff },
    'casa',
    [profile],
    answer({ error: 'other_household' }),
  )
  assert.equal(foreign.viewing, null)
  assert.equal(foreign.keep, false)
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

await test('TV browsers keep VLC without offering the phone-only Finder handler', () => {
  const links = (agent: string) =>
    playbackLinks(
      { film: 'tt9000102' },
      'https://media.example/clip',
      agent,
      'https://localhost/filme',
    )
  for (const agent of [
    'Linux; Android TV 12',
    'Android 11; Smart-TV',
    'Android 9; AFTMM Build/PS',
    'Android 11; Fire TV Stick',
    'Android 9; Silk/115.1 like Chrome',
    'Linux; Silk/102.1',
  ]) {
    assert.deepEqual(
      links(agent).map((link) => link.label),
      ['Abrir no VLC'],
    )
  }
  assert.match(
    links('Linux; Android 14; Pixel 7 Mobile')[0].href,
    /^intent:\/\/play\/tt9000102#Intent;scheme=finder;package=cloud.temestudo.finder.fixture;/,
  )
})

await test('the player hands off only the show and selected ordinals', () => {
  const props = {
    film: 'tt9000102',
    episode: { season: 2, episode: 7, code: 'T2E7' },
    household: 'private',
  }
  assert.deepEqual(playbackTarget(props), {
    film: props.film,
    season: 2,
    episode: 7,
  })
  assert.deepEqual(playbackTarget({ film: props.film }), { film: props.film })
})

await test('what the TV plays opens here at its place, for this profile alone (#3767)', async () => {
  const episode = {
    episode: 'tt9000700',
    season: 2,
    number: 7,
    code: 'T2E7',
    title: 'Fim',
  }
  const played = {
    film: 'tt9000102',
    episodeId: episode.episode,
    season: 2,
    episode: 7,
  }
  const viewing = await viewingFromTv(
    { ...played, position: 754_000 },
    'casa',
    profile,
    finderClient(async () => ({ show: played.film, episodes: [episode] })),
  )
  assert.deepEqual(viewing, {
    film: played.film,
    household: 'casa',
    attendees: [profile.person],
    chooser: profile.person,
    films: [],
    playbackProfile: profile.playbackProfile,
    episode,
    resume: { position: 754_000, paused: false },
    fromTv: played,
  })
})

await test('Ver aqui restores the anime identity when the chooser has an anime preference', async () => {
  const film = 'tt9000102'
  const viewer = {
    ...profile,
    playbackProfile: {
      ...profile.playbackProfile,
      animeAudio: 'subtitled' as const,
    },
  }
  const viewing = await viewingFromTv(
    { film, position: 10 },
    'casa',
    viewer,
    finderClient(async (action) => {
      assert.equal(action, 'titulo')
      return { id: film, anime: true }
    }),
  )
  assert.equal(viewing?.details?.anime, true)
  assert.deepEqual(viewing?.resume, { position: 10, paused: false })
  const offline = await viewingFromTv(
    { film, position: 10 },
    'casa',
    viewer,
    finderClient(async () => {
      throw new Error('offline')
    }),
  )
  assert.equal(offline?.resume.position, 10)
})

await test('a link to a season to come, which the list leaves out, asks for it by its number (#4950)', async () => {
  const episode = {
    episode: 'tt9000700',
    season: 3,
    number: 1,
    code: 'T3E1',
    title: '',
  }
  const film = 'tt9000102'
  const viewing = await handoffViewing(
    { film, season: 3, episode: 1 },
    'casa',
    [profile],
    finderClient(async (_, body) => ({
      show: film,
      episodes: (body as { season?: number }).season === 3 ? [episode] : [],
    })),
  )
  assert.deepEqual(viewing?.episode, episode)
})

await test('only a unique catalog episode for the selected profile reaches the player', async () => {
  const target = { film: 'tt9000102', season: 2, episode: 7 }
  const entry = {
    episode: 'tt9000700',
    season: 2,
    number: 7,
    code: 'T2E7',
    title: 'Fim',
  }
  const client = finderClient(async () => {
    throw new Error('Unexpected request')
  })
  const play = (episodes: (typeof entry)[]) =>
    handoffViewing(
      target,
      'casa',
      [profile],
      finderClient(async (action, body) => {
        assert.equal(action, 'episodios')
        const { season, ...asked } = body as { season?: number }
        assert.deepEqual(asked, { person: profile.person, show: target.film })
        assert.ok(season === undefined || season === target.season)
        return { show: target.film, episodes }
      }),
    )
  const film = {
    film: target.film,
    household: 'casa',
    attendees: [profile.person],
    chooser: profile.person,
    films: [],
    playbackProfile: profile.playbackProfile,
  }
  assert.deepEqual(
    await handoffViewing({ film: target.film }, 'casa', [profile], client),
    film,
  )
  assert.deepEqual(await play([{ ...entry, number: 6 }, entry]), {
    ...film,
    episode: entry,
  })
  for (const entries of [
    [],
    [{ ...entry, season: 1 }],
    [{ ...entry, episode: '' }],
    [entry, { ...entry, episode: 'tt9000701' }],
  ])
    assert.equal(await play(entries), null)
})

await test('a normal launch keeps the phone startup path, even when Linking fails', async () => {
  for (const getInitialURL of [
    async () => null,
    async () => 'finder://play/invalid',
    async () => {
      throw new Error('No intent')
    },
  ]) {
    const targets: ReturnType<typeof readHandoff>[] = []
    const stop = listenHandoff(
      { getInitialURL, addEventListener: () => ({ remove() {} }) },
      (target) => targets.push(target),
    )
    await Promise.resolve()
    stop()
    assert.deepEqual(targets, [null])
  }
})

await test('warm links supersede cold links and survive pairing until profile selection', async () => {
  let warm: (event: { url: string }) => void = () => assert.fail()
  const targets: ReturnType<typeof readHandoff>[] = []
  const links = {
    addEventListener(_: string, handler: typeof warm) {
      warm = handler
      return { remove() {} }
    },
    async getInitialURL() {
      return 'finder://play/tt9000102'
    },
  }
  const stop = listenHandoff(links, (t) => targets.push(t))
  await Promise.resolve()
  stop()
  const close = listenHandoff(links, (t) => targets.push(t))
  warm({ url: 'finder://play/tt9000103/2/7' })
  warm({ url: 'finder://play/invalid' })
  const episode = {
    episode: 'tt9000700',
    season: 2,
    number: 7,
    code: 'T2E7',
    title: 'Fim',
  }
  let paired = false
  const client = finderClient(async (action, body) => {
    if (action === 'codigo')
      return { url: 'https://finder.example', code: 'ABCDEFGH' }
    if (action === 'token') {
      paired = true
      return { status: 'ok' }
    }
    if (action === 'downloads') return []
    if (!paired) throw { code: 'pair' }
    if (action === 'episodios') return { show: body?.show, episodes: [episode] }
    return {
      profiles: [profile, { ...profile, person: 'iara', name: 'Iara' }],
      household: 'casa',
    }
  })
  assert.deepEqual(await client.onlinePhone(), { kind: 'login' })
  const pairing = await client.challenge()
  assert.equal(pairing.kind, 'pair')
  const home = await client.resume(pairing)
  assert.equal(home.kind, 'profiles')
  assert.deepEqual(targets, [
    { film: 'tt9000102' },
    { film: 'tt9000103', season: 2, episode: 7 },
  ])
  const target = targets[1]
  assert.ok(target)
  const viewing = await handoffViewing(
    target,
    home.household,
    home.profiles,
    client,
    home.profiles[1],
  )
  assert.deepEqual(viewing, {
    film: 'tt9000103',
    household: 'casa',
    attendees: [profile.person, 'iara'],
    chooser: 'iara',
    films: [],
    playbackProfile: profile.playbackProfile,
    episode,
  })
  const remaining = await handoffViewing(
    target,
    home.household,
    [home.profiles[0]],
    client,
    {
      ...home.profiles[1],
      playbackProfile: { ...profile.playbackProfile, subtitleSize: 'large' },
    },
  )
  assert.equal(remaining?.chooser, 'bruno')
  assert.deepEqual(remaining?.playbackProfile, profile.playbackProfile)
  close()
})

await test('a controller shows only the prepared source reported by the TV', async () => {
  const { playbackStatus } = await import('./live.ts')
  const state = { playing: false, position: 12000, duration: 60000 }
  assert.equal(playbackStatus(state), 'Em pausa · 0:12 / 1:00')
  assert.equal(
    playbackStatus({ ...state, position: 1_520_000, duration: 6_300_000 }),
    'Em pausa · 25:20 / 1:45:00',
  )
  assert.equal(
    playbackStatus({ ...state, source: 3 }),
    'Em pausa · 0:12 / 1:00 · Fonte 3',
  )
})

await test('Explore announces empty, singular and plural results', async () => {
  const { discoveryStatus, resultCount } = await import('./discovery.ts')
  const films = [
    { id: 'tt1', title: 'Mar' },
    { id: 'tt2', title: 'Sol' },
  ]
  const title = (total: number) =>
    discoveryStatus({
      films: films.slice(0, total),
      groups: [],
      total,
      next: null,
    }).title
  assert.equal(resultCount(0), '0 resultados')
  assert.equal(title(0), 'Nenhum título encontrado.')
  assert.equal(title(1), '1 resultado')
  assert.equal(title(2), '2 resultados')
})

await test('discovery distinguishes provisional results and uncounted streaming pages', async () => {
  const { discoveryStatus } = await import('./discovery.ts')
  const page = {
    films: [],
    groups: [],
    total: null,
    next: 'more',
    computing: true,
    warnings: ['Serviço indisponível'],
  }
  const client = finderClient(async () => page)
  const status = discoveryStatus(
    await client.explore('bruno', { servico: '8' }),
  )
  assert.equal(status.title, 'Nenhum resultado até aqui')
  assert.match(status.notice, /Calculando.*mais votados/)
  assert.match(status.notice, /Serviço indisponível/)
  assert.equal(
    discoveryStatus({ ...page, films: [{ id: 'tt1', title: 'Mar' }] }).title,
    'Resultados',
  )
})

await test('group discovery starts unseen and drops the opt-out when leaving the group', async () => {
  const { pick } = await import('./discovery.ts')
  const people = {
    key: 'grupo',
    title: 'Assistir com',
    options: [{ value: 'iara', label: 'Iara' }],
  }
  const seen = { key: 'visto', title: 'Já vi?', options: [] }
  const everything = pick({ grupo: 'iara' }, seen, 'todos')
  assert.deepEqual(everything, { grupo: 'iara', visto: 'todos' })
  assert.deepEqual(pick(everything, seen, 'todos'), { grupo: 'iara' })
  assert.deepEqual(pick(everything, people, 'iara'), {})
})

await test('an unpaired installation can enter a Casa before requesting a QR challenge', async () => {
  const membershipUrl =
    'https://finder.temestudo.cloud/casas/casa-do-bruno#membros'
  let installed = false
  const client = finderClient(async (action, body) => {
    if (action === 'downloads') return []
    if (action === 'entrar') {
      assert.deepEqual(body, {
        identifier: 'sala-azul',
        password: ' uma senha comprida ',
      })
      installed = true
      return {}
    }
    assert.equal(action, 'perfis')
    if (!installed) throw Object.assign(new Error(), { code: 'pair' })
    return {
      household: 'casa-do-bruno',
      profiles: [{ person: 'iara', name: 'Iara' }],
      id: '1234abcd',
      membershipUrl,
    }
  })
  assert.deepEqual(await client.home(), { kind: 'login' })
  assert.deepEqual(await client.startPhone(), { kind: 'login' })
  assert.deepEqual(await client.signIn('sala-azul', ' uma senha comprida '), {
    kind: 'profiles',
    household: 'casa-do-bruno',
    profiles: [{ person: 'iara', name: 'Iara' }],
    id: '1234abcd',
    membershipUrl,
  })
})

await test('discovery keeps the primary playback profile when the group changes or clears', async () => {
  const client = finderClient(async () => ({
    profiles: [
      { person: 'iara', name: 'Iara' },
      {
        person: 'bruno',
        name: 'Bruno',
        playbackProfile: { subtitleSize: 'small' },
      },
      { person: 'vera', name: 'Vera' },
    ],
  }))
  const profiles = await client.profiles()
  const [iara, bruno, vera] = profiles
  assert.deepEqual(discoveryViewers(bruno, profiles, { grupo: 'iara' }), [
    bruno,
    iara,
  ])
  assert.deepEqual(discoveryViewers(bruno, profiles, { grupo: 'vera' }), [
    bruno,
    vera,
  ])
  assert.deepEqual(discoveryViewers(bruno, profiles, {}), [bruno])
})

await test('a group opens its own recommendations and records one rating per chosen viewer', async () => {
  const attendees = ['iara', 'bruno']
  const film = { id: 'tt9000102', title: 'Sal e Ferrugem' }
  const client = finderClient(async (action, body) => {
    if (action === 'sessao') {
      assert.deepEqual(body, { attendees })
      return { session: 'fixture', films: [film] }
    }
    assert.equal(action, 'assistida')
    assert.deepEqual(body, {
      film: film.id,
      viewers: [
        { person: 'iara', rating: 9 },
        { person: 'bruno', rating: 6 },
      ],
    })
    return { watched: '2026-11-20' }
  })
  assert.deepEqual((await client.group(attendees)).films, [film])
  await client.watched(film.id, attendees, { bruno: 6, iara: 9 })
})

await test('a refused password stays on the Casa form without requesting a pairing code', async () => {
  const client = finderClient(async (action) => {
    assert.equal(action, 'entrar')
    throw Object.assign(new Error(), { code: 'pair' })
  })
  assert.deepEqual(await client.signIn('sala', 'incorreta'), {
    kind: 'login',
    refused: true,
  })
})

await test('Back from a cast outside the TV search keeps the catalog title and local cards', () => {
  const film = { id: 'tt9000104', title: 'As Horas Lentas', year: 2021 }
  const cast = { id: 'tt9000102', title: 'Maré Baixa' }
  const screen = {
    film,
    search: { query: 'Horas', films: [film] },
    shelf: { title: 'TV', films: [] },
  }
  const next = afterViewing(screen, cast.id, cast.title)
  assert.ok(next)
  assert.deepEqual(next, { ...screen, film: cast })
  assert.equal(afterViewing(next, film.id)?.film, film)
  const card = { ...cast, year: 2015 }
  const shelf = { ...screen.shelf, films: [card] }
  assert.equal(
    afterViewing({ ...screen, shelf }, cast.id, cast.title)?.film,
    card,
  )
})

await test('a replacement on the TV changes the rated film and keeps the TV viewers', async () => {
  const a = { id: 'tt9000102', title: 'A' }
  const b = { id: 'tt9000103', title: 'B' }
  const screen = {
    film: a,
    viewers: ['iara', 'bruno'],
    shelf: { title: 'TV', films: [a, b] },
  }
  const next = afterViewing(screen, b.id)
  assert.ok(next)
  assert.equal(next.film, b)
  const client = finderClient(async (action, body) => {
    assert.equal(action, 'assistida')
    assert.deepEqual(body, {
      film: b.id,
      viewers: [{ person: 'iara' }, { person: 'bruno', rating: 8 }],
    })
  })
  await client.watched(next.film.id, next.viewers, { bruno: 8 })
})

await test('the page a link opened keeps its title and year after a play the player does not name (#3709)', () => {
  const film = { id: 'tt9000104', title: 'As Horas Lentas', year: 2021 }
  const screen = { film, shelf: { title: 'TV', films: [] } }
  assert.equal(afterViewing(screen, film.id, null), screen)
  assert.equal(afterViewing(screen, film.id, film.title), screen)
})

await test('a film no shelf has and the player does not name is never called by its id (#3709)', () => {
  const screen = { shelf: { title: 'TV', films: [] } }
  assert.equal(afterViewing(screen, 'tt9000104', null), undefined)
  assert.equal(afterViewing(screen, 'tt9000104', ''), undefined)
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

await test('offline next passes only opted-in fillers, retaining their manual entries', async () => {
  const show = 'tt0409591'
  const episodes = [
    { episode: 'a', season: 1, number: 1, code: 'T1E1' },
    {
      episode: 'b',
      season: 1,
      number: 2,
      code: 'T1E2',
      episodeKind: 'filler',
      skipFiller: true,
    },
    { episode: 'c', season: 2, number: 1, code: 'T2E1', episodeKind: 'mixed' },
  ]
  const client = finderClient(async () => ({ show, episodes }))
  const [first] = await client.seasons('iara', show)
  assert.deepEqual(
    first.episodes.map((e) => [e.episode, e.successorCode]),
    [
      ['a', 'T2E1'],
      ['b', 'T2E1'],
    ],
  )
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

await test('a locked viewer submits the PIN only to unlock, never in group requests', async () => {
  const calls: unknown[] = []
  const client = finderClient(async (action, data) => {
    calls.push([action, data])
    return { films: [] }
  })
  await client.unlock('iara', '0042')
  await client.group(['iara', 'teo'])
  assert.deepEqual(calls, [
    ['desbloquear', { person: 'iara', pin: '0042' }],
    ['sessao', { attendees: ['iara', 'teo'] }],
  ])
})

await test('Início of a group is asked ahead only once two are in it, and never past a PIN', async () => {
  const calls: unknown[] = []
  const client = finderClient(async (action, body) => {
    calls.push([action, body])
    return {}
  })
  const [bruno, iara] = [
    { person: 'bruno', name: 'Bruno' },
    { person: 'iara', name: 'Iara' },
  ]
  await client.prepareGroup([bruno])
  await client.prepareGroup([bruno, { ...iara, locked: true }])
  assert.deepEqual(calls, [])
  await client.prepareGroup([iara, bruno])
  // Inside `prepare`, a server from before it refuses it and opens no Sessão.
  assert.deepEqual(calls, [
    ['sessao', { prepare: { attendees: ['iara', 'bruno'], chooser: 'iara' } }],
  ])
})

await test('shared discovery excludes private lists and keeps individual filters out of group requests', async () => {
  const { discoverySearch } = await import('./filter-query.ts')
  const filters = {
    genero: 'Drama',
    ordem: 'prevista',
    visto: 'sim',
    lista: 'sim',
    q: 'Farol',
    ano: 'este',
  }
  const shared = { ...filters, lista_id: '0123456789' }
  // An old link's year is one of the Ano filter's values (#3175).
  const { ano: _, ...read } = { ...filters, decada: 'este' }
  assert.deepEqual(discoverySearch(shared), read)
  assert.deepEqual(discoverySearch({ ...shared, grupo: 'iara' }), {
    genero: 'Drama',
    decada: 'este',
    q: 'Farol',
  })
})

await test('the picker queues an episode or its season for the first group viewer', async () => {
  const show = {
    id: 'tt9050701',
    title: 'Vila Serena',
    household: 'casa-do-bruno',
  }
  const profile = { person: 'bruno', name: 'Bruno' }
  const viewers = [profile, { person: 'iara', name: 'Iara' }]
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
      airDate: '2026-11-21',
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
    successorCode: 'T2E2',
  }
  const second = {
    airDate: '2026-11-21',
    id: 'tt9050714',
    season: 2,
    number: 2,
    title: 'Vila Serena · T2E2 · O Farol',
  }
  assert.deepEqual(
    await client.downloadEpisodes(viewers, show, season.episodes, 720),
    {
      ...profile,
      household: show.household,
      show: show.id,
      quality: 720,
      cellular: false,
      episodes: [first, second],
    },
  )
  assert.deepEqual(
    await client.downloadEpisodes(
      viewers,
      show,
      [season.episodes[1]],
      1080,
      true,
    ),
    {
      ...profile,
      household: show.household,
      show: show.id,
      quality: 1080,
      cellular: true,
      episodes: [second],
    },
  )
})

await test('an open library drops pending episodes on revocation and accepts retries only for its profile', async () => {
  const saved = { id: 'tt9050713', title: 'Inverno', quality: 720 }
  const next = {
    id: 'tt9050714',
    title: 'O Farol',
    quality: 720,
    progress: 'queued',
  }
  const films = [saved, next]
  const failed = [saved, { ...next, progress: 'failed' }]
  assert.deepEqual(updateLibrary('bruno', films, { revoked: true }), [saved])
  const event = { person: 'bruno', films: failed }
  assert.deepEqual(updateLibrary('iara', films, event), films)
  const visible = updateLibrary('bruno', films, event)
  assert.deepEqual(visible, failed)
  const client = finderClient(async (action, body) => {
    assert.equal(action, 'download')
    assert.deepEqual(body, { person: 'bruno', retry: next.id })
    return {}
  })
  await client.retry('bruno', visible[1].id)
})

await test('a download event that changes nothing on her Downloads gives the same films back (#3470)', () => {
  const saved = { id: 'tt9050713', title: 'Inverno', quality: 720 }
  const next = {
    id: 'tt9050714',
    title: 'O Farol',
    quality: 720,
    progress: '≈4%',
  }
  const films = [saved, next]
  const same = (event: DownloadEvent) =>
    assert.equal(updateLibrary('bruno', films, event), films)
  // Another profile's, a title that is not in hers, and her own again.
  same({ person: 'iara', ...next, progress: '≈5%' })
  same({ person: 'bruno', ...next, id: 'tt9050715' })
  same({ person: 'bruno', ...next })
  same({ person: 'bruno', films: [{ ...saved }, { ...next }] })
  const ready = [saved]
  assert.equal(updateLibrary('bruno', ready, { revoked: true }), ready)
})

await test('each percent, the end and a failure of a download show in her Downloads (#3470)', () => {
  const saved = { id: 'tt9050713', title: 'Inverno', quality: 720 }
  const next = { id: 'tt9050714', title: 'O Farol', quality: 720 }
  const films = [saved, { ...next, progress: '≈4%' }]
  const progressAfter = (event: DownloadEvent) =>
    updateLibrary('bruno', films, event).map(({ progress }) => progress)
  for (const progress of ['≈5%', '100%', 'failed', undefined]) {
    const step = { ...next, ...(progress && { progress }) }
    assert.deepEqual(progressAfter({ person: 'bruno', ...step }), [
      undefined,
      progress,
    ])
    assert.deepEqual(progressAfter({ person: 'bruno', films: [saved, step] }), [
      undefined,
      progress,
    ])
  }
  // One leaves, one is watched here.
  assert.deepEqual(progressAfter({ person: 'bruno', films: [saved] }), [
    undefined,
  ])
  const watched = [{ ...saved, position: 9000 }, films[1]]
  assert.deepEqual(
    updateLibrary('bruno', films, { person: 'bruno', films: watched }),
    watched,
  )
})

await test('Início draws nothing again for a percent of what already downloads (#3470)', () => {
  const film = (id: string, progress?: string) => ({
    id,
    title: id,
    quality: 720,
    ...(progress && { progress }),
  })
  const none: readonly string[] = []
  assert.equal(downloading(none, { person: 'iara', films: [film('a')] }), none)
  assert.equal(downloading(none, { person: 'iara', ...film('a') }), none)
  assert.equal(downloading(none, { revoked: true }), none)
  const active = downloading(none, {
    person: 'iara',
    films: [film('a', '≈1%'), film('b', 'queued')],
  })
  assert.equal(
    downloading(active, { person: 'iara', ...film('a', '≈2%') }),
    active,
  )
  assert.equal(
    downloading(active, {
      person: 'iara',
      films: [film('a', '≈3%'), film('b', 'queued'), film('c')],
    }),
    active,
  )
})

await test('Início knows what is downloading, for anyone on the phone (#2955)', () => {
  const film = (id: string, progress?: string) => ({
    id,
    title: id,
    quality: 720,
    ...(progress && { progress }),
  })
  const queue = downloading([], {
    person: 'iara',
    films: [film('saved'), film('now', '≈40%'), film('next', 'queued')],
  })
  assert.equal(queue.length, 2)
  // Another profile's title starts, then ends, and hers go on.
  const started = downloading(queue, { person: 'bruno', ...film('now', '≈1%') })
  assert.equal(started.length, 3)
  // Its next step is not another download.
  assert.equal(
    downloading(started, { person: 'bruno', ...film('now', '≈2%') }).length,
    3,
  )
  // The phone says a finished title with no progress.
  const ended = { person: 'bruno', ...film('now') }
  assert.deepEqual(downloading(started, ended), queue)
  // What stopped is not downloading: it waits for Wi-Fi, or for her.
  for (const stop of ['wifi', 'offline', 'failed', 'unsupported', 'space: 1'])
    assert.deepEqual(
      downloading([], { person: 'iara', films: [film('now', stop)] }),
      [],
    )
  // Canceled: the profile's whole library comes again, without it.
  assert.deepEqual(
    downloading(queue, { person: 'iara', films: [film('saved')] }),
    [],
  )
  assert.deepEqual(downloading(queue, { revoked: true }), [])
})

await test('the Downloads PIN opens only the local library', async () => {
  const client = finderClient(async (action, body) => {
    assert.equal(action, 'downloads')
    assert.deepEqual(body, { person: 'iara', pin: '0042' })
    return {}
  })
  await client.unlockDownloads('iara', '0042')
})

await test('canceling a season leaves preferences untouched and the next season still asks', async () => {
  let saved: unknown = null
  const client = finderClient(async (action, body) => {
    assert.equal(action, 'download-options')
    if (body) saved = body
    return saved
  })
  const start = async () => {
    assert.fail('a season cannot start before confirmation')
  }
  const first = await client.prepareDownload('season', start)
  assert.deepEqual(first, {
    options: { quality: 0, cellular: false },
    editing: true,
  })
  assert.equal(saved, null)
  const options = { quality: 720, cellular: false }
  await client.saveDownloadOptions(options)
  const confirmation = { options, editing: false }
  assert.deepEqual(await client.prepareDownload('season', start), confirmation)
  assert.deepEqual(await client.prepareDownload('season', start), confirmation)
})

await test('late download completion cannot replace a newer playback handoff', async () => {
  const navigation = screenNavigation()
  const shown: string[] = []
  const library = async () => {
    shown.push('library')
  }
  let finish!: () => void
  const pending = new Promise<void>((resolve) => {
    finish = resolve
  })
  const download = navigation.afterDownload(() => pending, library)
  const current = navigation.begin()
  finish()
  await download
  assert.deepEqual(shown, [])
  assert.equal(current(), true)
  await navigation.afterDownload(async () => {}, library)
  assert.deepEqual(shown, ['library'])
})

await test('a pending phone challenge survives the browser but an opening grant never does', async () => {
  const { administrationExit } = await import('./client.ts')
  let exits = 0
  const hooks = administrationExit(() => exits++, true)
  hooks.state('background')
  hooks.state('active')
  assert.equal(hooks.active(), true)
  hooks.opening()
  hooks.state('background')
  assert.equal(exits, 1)
})

await test('Back, background and inactivity each leave administration once, while foreground keeps it open', async () => {
  const { administrationExit } = await import('./client.ts')
  for (const reason of ['back', 'background', 'timeout'] as const) {
    let exits = 0
    const hooks = administrationExit(() => exits++)
    hooks.state('active')
    assert.equal(exits, 0)
    if (reason === 'back') assert.equal(hooks.back(), true)
    if (reason === 'background') hooks.state('background')
    if (reason === 'timeout') hooks.timeout()
    assert.equal(exits, 1)
    hooks.state('inactive')
    hooks.timeout()
    assert.equal(exits, 1)
  }
})

await test('disconnecting this device and rotating its shared password return straight to login', async () => {
  const client = finderClient(async (path) => {
    assert.equal(path, 'administrar')
    return { saved: true, signedOut: true }
  })
  for (const action of ['login', 'disconnect']) {
    assert.deepEqual(await client.administer({ action }), { kind: 'login' })
  }
})

await test('the live status of the Casa services is asked after the administration page, with no change', async () => {
  const asked: unknown[] = []
  const client = finderClient(async (path, body) => {
    asked.push([path, body])
    return { status: { deepl: { state: 'refused' } }, proof: 'same' }
  })
  assert.deepEqual(await client.serviceStatus(), {
    deepl: { state: 'refused' },
  })
  assert.deepEqual(asked, [['administrar', { action: 'status' }]])
})

await test('a delayed Conta confirmation cannot use a new grant after leaving the device screen', async () => {
  const { administrationExit } = await import('./client.ts')
  for (const event of ['back', 'background', 'timeout', 'exit'] as const) {
    let exits = 0
    const session = administrationExit(() => exits++)
    const commands: string[] = []
    const confirm = () => {
      if (session.active()) commands.push('history')
    }
    confirm()
    if (event === 'background') session.state('background')
    else session[event]()
    session.state('active')
    confirm()
    session.exit()
    assert.deepEqual(commands, ['history'])
    assert.equal(exits, 1)
  }
})

await test('a confirmed title takes the place of whatever the TV said last, once', async () => {
  const { liveController } = await import('./live.ts')
  const sent: object[] = []
  const remote = liveController((m) => sent.push(m))
  const state = {
    type: 'state' as const,
    film: 'tt9000102',
    playing: true,
    position: 5000,
    duration: 60000,
    generation: 2,
    nonce: 'a',
  }
  const target = {
    film: 'tt9050703',
    season: 2,
    episode: 1,
    episodeId: 'tt9050733',
  }
  assert.equal(remote.cast(target), false)
  remote.receive(state)
  remote.receive({ ...state, generation: 3, nonce: 'c' })
  assert.equal(remote.cast(target), true)
  assert.equal(remote.cast(target), false)
  assert.deepEqual(sent, [
    {
      type: 'replace',
      nonce: 'c',
      ...target,
    },
  ])
})

await test('buttons from the previous title cannot spend the new nonce', async () => {
  const { liveController, playbackSteps } = await import('./live.ts')
  const sent: object[] = []
  const remote = liveController((frame) => sent.push(frame))
  const first = {
    type: 'state' as const,
    film: 'tt9000102',
    generation: 1,
    nonce: 'a',
    playing: true,
    position: 2000,
    duration: 60000,
  }
  remote.receive(first)
  const advance = playbackSteps(first, remote)[2]!
  const second = { ...first, film: 'tt9000101', generation: 2, nonce: 'b' }
  remote.receive(second)
  advance.run()
  assert.deepEqual(sent, [])
  playbackSteps(second, remote)[2]!.run()
  assert.deepEqual(sent, [{ type: 'seek', position: 12000, nonce: 'b' }])
})

await test('an episode replacement can be confirmed during the next offer', async () => {
  const { liveController } = await import('./live.ts')
  const sent: object[] = []
  const remote = liveController((frame) => sent.push(frame))
  const first = {
    type: 'state' as const,
    film: 'tt9050701',
    episodeId: 'tt9050713',
    generation: 1,
    nonce: 'a',
    playing: true,
    position: 2000,
    duration: 60000,
  }
  remote.receive(first)
  remote.receive({ ...first, playing: false, countdown: true, nonce: 'b' })
  remote.cast({ film: 'tt9000102' })
  assert.deepEqual(sent, [{ type: 'replace', film: 'tt9000102', nonce: 'b' }])
})

await test('remote offers cancellation only during countdown and spends the next command once', async () => {
  const { liveController, playbackSteps } = await import('./live.ts')
  const sent: object[] = []
  const remote = liveController((frame) => sent.push(frame))
  const state = {
    type: 'state' as const,
    film: 'tt9050701',
    playing: false,
    position: 60000,
    duration: 60000,
    nonce: 'end',
    countdown: true,
  }
  remote.receive(state)
  const buttons = playbackSteps(state, remote)
  assert.deepEqual(
    buttons.map((b) => b.label),
    ['Cancelar contagem', 'Próximo episódio'],
  )
  buttons[0].run()
  remote.receive({ ...state, nonce: 'manual', countdown: false })
  const manual = playbackSteps({ ...state, countdown: false }, remote)
  assert.deepEqual(
    manual.map((b) => b.label),
    ['Próximo episódio'],
  )
  manual[0].run()
  manual[0].run()
  assert.deepEqual(sent, [
    { type: 'cancel', nonce: 'end' },
    { type: 'next', nonce: 'manual' },
  ])
})

await test('stale buttons leave the same episode’s new controls usable', async () => {
  const { liveController, playbackSteps } = await import('./live.ts')
  const sent: object[] = []
  const remote = liveController((frame) => sent.push(frame))
  const playing = {
    type: 'state' as const,
    film: 'tt9050701',
    episodeId: 'tt9050713',
    generation: 1,
    playing: true,
    position: 2000,
    duration: 60000,
    nonce: 'playback',
  }
  const offer = { ...playing, playing: false, countdown: true, nonce: 'offer' }
  const manual = { ...offer, countdown: false, nonce: 'manual' }
  remote.receive(playing)
  const buttons = playbackSteps(playing, remote)
  remote.receive(offer)
  const [cancel, next] = playbackSteps(offer, remote)
  buttons[1]!.run()
  buttons[2]!.run()
  assert.deepEqual(sent, [])
  cancel!.run()
  assert.deepEqual(sent, [{ type: 'cancel', nonce: 'offer' }])

  remote.receive(manual)
  cancel!.run()
  playbackSteps(manual, remote)[0]!.run()
  assert.deepEqual(sent.slice(1), [{ type: 'next', nonce: 'manual' }])

  remote.receive({ ...playing, nonce: 'resumed' })
  cancel!.run()
  next!.run()
  buttons[1]!.run()
  assert.deepEqual(sent.slice(2), [{ type: 'pause', nonce: 'resumed' }])
})

await test('Without Real-Debrid the page opens the title in the app: an intent on Android, the finder link elsewhere', () => {
  const target = { film: 'tt9000102', season: 2, episode: 7 } as const
  const page = 'https://finder.temestudo.cloud/filme/tt9000102'
  assert.deepEqual(appLink(target, 'Windows', page), {
    kind: 'app',
    label: 'Abrir no app',
    href: 'finder://play/tt9000102/2/7',
  })
  assert.match(
    appLink(target, 'Android', page).href,
    /^intent:\/\/play\/tt9000102\/2\/7#Intent;scheme=finder;package=cloud\.temestudo\.finder;/,
  )
})

void test('a group keeps to its youngest child, and the picker says her limit (#1957)', () => {
  const at = (age: number, maxRating: string) => ({ child: { age, maxRating } })
  assert.equal(childRating([{}, {}]), null)
  assert.equal(childRating([at(12, '12'), {}, at(9, 'L')]), 'L')
  assert.equal(childRating([at(15, '14'), at(10, '10')]), '10')
  assert.equal(
    childDescription(at(12, '12')),
    ', perfil infantil, classificação até 12 anos',
  )
  assert.equal(
    childDescription(at(7, 'L')),
    ', perfil infantil, classificação livre',
  )
  assert.equal(childDescription({}), '')
})

await test('the TV asks for her Perfil and a Lista with her person, and refuses an answer that is not one (#2155)', async () => {
  const asked: unknown[] = []
  const client = finderClient(async (action, body) => {
    asked.push([action, body])
    if (action === 'perfil')
      return {
        profile: { profile: { handle: 'bruno', name: 'Bruno' }, lists: [] },
        history: { items: [], total: 0, next: null },
      }
    if (action === 'lista') return { list: { items: [] }, name: 'Bruno' }
    return {}
  })
  const perfil = await client.socialProfile('bruno')
  assert.equal(perfil.profile.profile.name, 'Bruno')
  const list = await client.socialList('bruno', '0123456789')
  assert.equal(list.name, 'Bruno')
  await client.socialProfile('iara', true)
  await client.socialList('iara', '0123456789', true)
  await client.sharedList(
    'iara',
    'https://finder.example/u/bruno/lista/0123456789',
  )
  await assert.rejects(client.sharedList('iara', 'lista inválida'))
  assert.deepEqual(asked, [
    ['perfil', { person: 'bruno' }],
    ['lista', { person: 'bruno', id: '0123456789' }],
    ['perfil', { person: 'iara', personal: true }],
    ['lista', { person: 'iara', id: '0123456789', personal: true }],
    [
      'lista',
      { person: 'iara', owner: 'bruno', id: '0123456789', personal: true },
    ],
  ])
  const broken = finderClient(async () => ({ profile: null }))
  await assert.rejects(broken.socialProfile('bruno'))
  await assert.rejects(broken.socialList('bruno', '0123456789'))
})

await test('a group keeps the Sessão the TV opened, to show it as the Sessão de hoje (#2156)', async () => {
  const client = finderClient(async () => ({ session: 's1', films: [] }))
  assert.equal((await client.group(['iara', 'teo'])).session, 's1')
})

await test('the device reads the Casa’s Sessões, a Sessão as its view, and only what changed (#2156)', async () => {
  const calls: unknown[] = []
  const view = { id: 's1', revision: 'r1' }
  const client = finderClient(async (action, body) => {
    calls.push([action, body])
    if (action === 'sessoes') return { sessions: [{ id: 's1', date: 'd' }] }
    if (action === 'sessao-ler') return body?.revision ? { same: true } : view
    return { session: 's1', film: 'tt1' }
  })
  assert.deepEqual(await client.sessions(), [{ id: 's1', date: 'd' }])
  assert.deepEqual(await client.session('s1'), view)
  assert.equal(await client.session('s1', 'r1'), null)
  await client.confirmTonight('s1', 'tt1')
  assert.deepEqual(calls.at(-1), ['hoje', { session: 's1', film: 'tt1' }])
})

await test('following a Sessão asks one question at a time and stops once tonight is confirmed (#2156)', async () => {
  const shown: string[] = []
  const answers = [
    { open: true, revision: 'a' },
    null,
    { open: true, revision: 'b', tonight: { confirmed: true } },
  ]
  let asked = 0
  const follow = sessionFollow(
    async () => answers[asked++] as never,
    (view) => shown.push(view.revision),
  )
  await Promise.all([follow.check(), follow.check()])
  await follow.check()
  await follow.check()
  await follow.check()
  assert.deepEqual(shown, ['a', 'b'])
  assert.equal(asked, 3)
  assert.equal(follow.following(), false)
})

await test('phone requests details for the selected season in one call', async () => {
  const calls: unknown[] = []
  const show = 'tt9050701'
  const episode = {
    episode: 'tt9050713',
    season: 2,
    number: 1,
    title: 'Inverno',
    airDate: '2026-11-21',
    today: '2026-11-20',
    synopsis: 'A vila enfrenta uma tempestade.',
  }
  const client = finderClient(async (action, body) => {
    calls.push([action, body])
    return { show, episodes: [episode] }
  })
  assert.deepEqual(await client.seasons('iara', show, 2), [
    { number: 2, episodes: [episode] },
  ])
  assert.deepEqual(calls, [['episodios', { person: 'iara', show, season: 2 }]])
})

await test('only a confirmed choice persists and every season still needs confirmation', async () => {
  let saved: unknown = null
  const reopen = () =>
    finderClient(async (action, body) => {
      assert.equal(action, 'download-options')
      if (body) saved = body
      return saved
    })
  const transfers: unknown[] = []
  const start = async (options: unknown) => {
    transfers.push(options)
  }
  const first = await reopen().prepareDownload('single', start)
  assert.deepEqual(first, {
    options: { quality: 0, cellular: false },
    editing: true,
  })
  assert.equal(saved, null)
  assert.deepEqual(transfers, [])
  const choice = { quality: 720, cellular: true }
  await reopen().saveDownloadOptions(choice)
  assert.equal(await reopen().prepareDownload('single', start), undefined)
  assert.deepEqual(await reopen().prepareDownload('season', start), {
    options: choice,
    editing: false,
  })
  assert.deepEqual(await reopen().prepareDownload('edit', start), {
    options: choice,
    editing: true,
  })
  assert.deepEqual(transfers, [choice])
})

await test('phone play, continue and an episode use the current group and her settings', async () => {
  const client = finderClient(async () => ({
    profiles: [
      profile,
      {
        ...profile,
        person: 'iara',
        name: 'Iara',
        playbackProfile: { ...profile.playbackProfile, maxResolution: 720 },
      },
    ],
  }))
  const profiles = await client.profiles()
  const [bruno, iara] = profiles
  const group = discoveryViewers(iara, profiles, { grupo: 'bruno' })
  const episode = {
    episode: 'tt9000111',
    season: 1,
    number: 1,
    code: 'T1 E1',
    title: 'A chegada',
  }
  for (const item of [
    undefined,
    episode,
    { ...episode, number: 2, episode: 'tt9000112' },
  ]) {
    const viewing = viewingSelection(group, iara, item)
    assert.deepEqual(viewing.attendees, ['iara', 'bruno'])
    assert.equal(viewing.chooser, 'iara')
    assert.equal(viewing.playbackProfile.maxResolution, 720)
    assert.deepEqual(viewing.episode, item)
  }
  // Começar do início (#3965): the same play, for the same people, at 0.
  assert.deepEqual(
    viewingSelection(group, iara, episode, undefined, undefined, true),
    {
      ...viewingSelection(group, iara, episode),
      resume: { position: 0, paused: false },
    },
  )
  assert.equal('resume' in viewingSelection(group, iara, episode), false)
  assert.deepEqual(viewingSelection([iara], bruno).attendees, ['iara'])
  assert.equal(viewingSelection([iara], bruno).chooser, 'iara')
})

await test('returning to a group updates the chooser’s episode without replacing the group recommendation', async () => {
  const viewers = [profile, { ...profile, person: 'iara' }]
  const episode = {
    episode: 'tt9050714',
    season: 2,
    number: 2,
    code: 'T2E2',
    title: 'O Farol',
  }
  const unfinished = [
    { id: 'tt9050701', title: 'Vila', episode, position: 17000 },
  ]
  const client = finderClient(async (path, body) => {
    assert.equal(path, 'prateleiras')
    assert.deepEqual(body, {
      person: 'iara',
      attendees: ['bruno', 'iara'],
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    })
    return { shelves: [], unfinished }
  })
  const group = { title: 'Juntos', films: [], session: 'keep' }
  assert.deepEqual(await client.refreshShelf(group, viewers, viewers[1]), {
    ...group,
    unfinished,
  })
})

await test('a phone search keeps each gallery and its order when moving between kinds', async () => {
  const { galleryText, switchKind } = await import('./title-search.ts')
  const films = { decada: '1990', ordem: 'nota', cursor: 'next' }
  const shows = { tipo: 'serie', decada: '2010' }
  const next = galleryText(films, 'the body')
  assert.deepEqual(next, { decada: '1990', ordem: 'nota', q: 'the body' })
  assert.deepEqual(switchKind(next, { tipo: 'serie' }, { left: shows }), {
    ...shows,
    q: 'the body',
  })
  assert.deepEqual(galleryText(next, ''), { decada: '1990', ordem: 'nota' })
  // A search from Lançamentos goes to the Galeria (#2716).
  assert.deepEqual(galleryText({ destaque: 'lancamentos' }, 'the body'), {
    q: 'the body',
  })
})

await test('Explore offers only the kind leading the authorized catalog, independent of gallery size', async () => {
  const { otherKind } = await import('./title-search.ts')
  const film = { id: 'film', title: 'Vento Norte' }
  const show = { id: 'show', title: 'Estação Norte', kind: 'show' as const }
  assert.equal(otherKind([film, show], { tipo: 'filme' }), undefined)
  assert.equal(otherKind([show, film], { tipo: 'serie' }), undefined)
  assert.deepEqual(otherKind([show, film], { tipo: 'filme' }), {
    label: 'Ver em Séries',
    tipo: 'serie',
  })
  assert.deepEqual(otherKind([film, show], { tipo: 'serie' }), {
    label: 'Ver em Filmes',
    tipo: 'filme',
  })
  // An anime on a page that leaves the anime out (#3189).
  const anime = { ...show, anime: true as const }
  const without: Filters[] = [
    { tipo: 'filme' },
    { tipo: 'serie', 'sem-tipo': 'anime' },
    { 'sem-tipo': 'anime' },
  ]
  for (const filters of without)
    assert.deepEqual(otherKind([anime], filters), {
      label: 'Ver em Anime',
      tipo: 'anime',
    })
  assert.equal(otherKind([anime], { tipo: 'serie' }), undefined)
  assert.equal(
    otherKind([show], { tipo: 'serie', 'sem-tipo': 'anime' }),
    undefined,
  )
  assert.equal(otherKind([], { tipo: 'serie' }), undefined)
  // No kind on already holds every title (#2714).
  assert.equal(otherKind([show, film], {}), undefined)
  // Under Anime a title that is not one leaves for its own kind (#3189).
  assert.deepEqual(otherKind([show, film], { tipo: 'anime' }), {
    label: 'Ver em Séries',
    tipo: 'serie',
  })
})

await test('phone and TV keep the group, order and search across a switch, clear and Back', async () => {
  const { galleryVisit, switchKind, clearGallery } =
    await import('./title-search.ts')
  for (const [source, destination] of [
    [{ tipo: 'serie', ordem: 'ano' }, { ordem: 'titulo' }],
    [{ ordem: 'titulo' }, { tipo: 'serie', ordem: 'ano' }],
  ] as const) {
    const filters = { ...source, q: 'norte', grupo: 'teo', decada: '2020' }
    const saved = {
      ...destination,
      q: 'old',
      grupo: 'vera',
      decada: '1990',
      cursor: 'old',
    }
    const origin = {
      query: 'norte',
      rating: { person: 'iara' },
      filters,
      otherFilters: saved,
      films: [{ id: 'x', title: 'Norte' }],
    }
    const visit = galleryVisit(
      origin,
      switchKind(filters, destination, { left: saved }),
    )
    assert.deepEqual(visit.filters, {
      ...destination,
      q: 'norte',
      grupo: 'teo',
      decada: '1990',
    })
    const cleared = galleryVisit(visit, clearGallery(visit.filters))
    assert.deepEqual(cleared.filters, {
      ...destination,
      q: 'norte',
      grupo: 'teo',
    })
    assert.equal(cleared.rating?.person, 'iara')
    assert.equal(cleared.back?.rating?.person, 'iara')
    assert.deepEqual(cleared.back?.filters, filters)
    assert.deepEqual(cleared.back?.films, origin.films)
    assert.deepEqual(
      switchKind({ q: 'norte' }, destination, { left: saved }).grupo,
      undefined,
    )
  }
})

await test('CSV destination picker permits one background trip without extending the grant', async () => {
  const { administrationExit } = await import('./client.ts')
  const session = administrationExit(() => {})
  session.picker(true)
  session.state('background')
  session.state('active')
  assert.ok(session.active())
  session.state('background')
  assert.equal(session.active(), false)
  const expired = administrationExit(() => {})
  expired.picker(true)
  expired.timeout()
  assert.equal(expired.active(), false)
})

await test('Amigos keeps the chosen actor when opening another profile and switches on re-entry', async () => {
  const calls: unknown[] = []
  const client = finderClient(async (action, body) => {
    calls.push([action, body])
    return {
      profile: { handle: 'iara' },
      lists: [],
      ok: true,
      items: [],
      next: null,
    }
  })
  const bruno = client.friends('bruno')
  await bruno.profile('iara')
  await bruno.act('seguir', { handle: 'iara', on: true })
  await client.friends('iara').feed()
  assert.deepEqual(calls, [
    [
      'amigos',
      { person: 'bruno', op: 'ler', path: 'perfil', query: { de: 'iara' } },
    ],
    [
      'amigos',
      {
        person: 'bruno',
        op: 'agir',
        path: 'seguir',
        body: { handle: 'iara', on: true },
      },
    ],
    [
      'amigos',
      { person: 'iara', op: 'ler', path: 'feed', query: { blocos: '1' } },
    ],
  ])
})

await test('changing chooser keeps every attendee and never promotes a locked profile', () => {
  const child = {
    ...profile,
    person: 'child',
    child: { age: 6, maxRating: 'L' },
  }
  const locked = { ...profile, person: 'ana', locked: true }
  const group: Profile[] = [profile, child, locked]
  assert.equal(chooseViewer(group, locked), group)
  const ana = { ...locked, locked: false }
  const viewers = chooseViewer([profile, child, ana], ana)
  assert.equal(childRating(viewers), childRating(group))
  assert.deepEqual(viewers, [ana, profile, child])
  assert.equal(viewingSelection(viewers, viewers[0]).chooser, 'ana')
})

await test('Android sends VLC the checkpoint in milliseconds and the public Finder subtitle', () => {
  const subtitleUrl = '/api/legendas/0123456789abcdef0123456789abcdef.vtt'
  const [app, vlc] = playbackLinks(
    { film: 'tt9000102' },
    'https://media.example/movie.mkv?signature=123',
    'Android',
    'https://finder.example/filme/tt9000102',
    { position: 2220000, subtitleUrl },
  )
  assert.match(vlc.href, /;l\.position=2220000;/)
  assert.ok(
    vlc.href.includes(
      ';S.subtitles_location=' +
        encodeURIComponent('https://finder.example' + subtitleUrl) +
        ';',
    ),
  )
  assert.doesNotMatch(app.href, /position|subtitles_location|signature/)
})

await test('VLC skips disabled or private subtitles and keeps desktop playback manual', () => {
  const links = (agent: string, subtitleUrl: string, subtitles?: null) =>
    playbackLinks(
      { film: 'tt9000102' },
      'https://media.example/movie.mkv',
      agent,
      'https://finder.example/filme/tt9000102',
      { position: 2220000, subtitleUrl, subtitles },
    )
  const vtt = '/api/legendas/0123456789abcdef0123456789abcdef.vtt'
  assert.doesNotMatch(links('Android', vtt, null)[1].href, /subtitles_location/)
  assert.doesNotMatch(
    links('Android', 'https://third.example' + vtt)[1].href,
    /subtitles_location/,
  )
  assert.doesNotMatch(
    links('Android', vtt + '?token=private')[1].href,
    /private/,
  )
  assert.equal(
    links('Linux', vtt)[0].href,
    'vlc://https://media.example/movie.mkv',
  )
})

await test('external playback refuses embedded credentials and intent fragments', () => {
  for (const url of [
    'https://user:pass@media.example/movie.mkv',
    'https://media.example/movie.mkv#Intent;end',
    'blob:https://media.example/id',
  ]) {
    for (const agent of ['Linux', 'Android']) {
      assert.deepEqual(
        playbackLinks(
          { film: 'tt9000102' },
          url,
          agent,
          'https://finder.example/',
        ),
        [],
      )
    }
  }
})

await test('Para ver on the TV is of who chooses, with who watches too (#3684)', async () => {
  const asked: unknown[] = []
  const client = finderClient(async (action, body) => {
    asked.push([action, body])
    return { films: [], total: 0, next: null }
  })
  await client.toWatch('ana', { ordem: 'curtos' }, '40', ['ana', 'theo'])
  await client.toWatch('ana', {})
  assert.deepEqual(asked, [
    [
      'para-ver',
      {
        person: 'ana',
        attendees: ['ana', 'theo'],
        ordem: 'curtos',
        cursor: '40',
      },
    ],
    ['para-ver', { person: 'ana' }],
  ])
})

await test('the phone or TV asks to reveal one episode for this profile only', async () => {
  const show = 'tt9050701'
  const reveal = 'tt9050713'
  const client = finderClient(async (action, body) => {
    assert.equal(action, 'episodios')
    assert.deepEqual(body, { person: 'iara', show, season: 2, reveal })
    return {
      show,
      episodes: [{ episode: reveal, season: 2, number: 1, title: 'Inverno' }],
    }
  })
  const [season] = await client.seasons('iara', show, 2, reveal)
  assert.equal(season.episodes[0].title, 'Inverno')
})

await test('the player offers no episode conversation with a child watching', () => {
  const child = {
    ...profile,
    person: 'child',
    child: { age: 7, maxRating: 'L' },
  }
  const people = [profile, child]
  assert.equal(
    viewingSelection(
      [profile],
      profile,
      undefined,
      [profile.person, child.person],
      people,
    ).noConversation,
    true,
  )
  assert.equal(viewingSelection(people, profile).noConversation, true)
  assert.equal(
    viewingSelection(people, profile, undefined, [profile.person])
      .noConversation,
    undefined,
  )
})

await test('a covered download names the series and code alone', async () => {
  const client = finderClient(async (_, body) => body?.episodes)
  assert.deepEqual(
    await client.downloadEpisodes(
      [{ person: 'ana', name: 'Ana' }],
      { id: 'tt9050701', title: 'Vila Serena', household: 'casa' },
      [
        {
          episode: 'tt9050713',
          season: 2,
          number: 1,
          code: 'T2E1',
          title: '',
          hidden: true,
        },
      ],
      720,
    ),
    [{ id: 'tt9050713', season: 2, number: 1, title: 'Vila Serena · T2E1' }],
  )
})

await test('the current TV group accompanies the catalog, previews and one reveal', async () => {
  const attendees = ['ana', 'teo']
  const show = 'tt9050701'
  const requests: unknown[] = []
  const client = finderClient(async (_, body) => {
    requests.push(body)
    return { show, episodes: [] }
  })
  await client.seasons(attendees, show)
  await client.seasons(attendees, show, 2)
  await client.seasons(attendees, show, 2, 'tt9050713')
  const group = { person: 'ana', attendees, show }
  assert.deepEqual(requests, [
    group,
    { ...group, season: 2 },
    { ...group, season: 2, reveal: 'tt9050713' },
  ])
})

await test('a request of the TV under an Episódio’s old id finds the file by it (#4137)', async () => {
  const said: unknown[] = []
  const receiver = downloadReceiver((action, body) => {
    if (action === 'downloads')
      return Promise.resolve([
        { id: 'tt9408211', title: '', quality: 0, former: ['tt0006500101'] },
      ])
    if (action !== 'baixar') throw new Error('It asks for ' + action)
    if (body.status) said.push(body.status)
    return Promise.resolve({
      items: [
        { id: 'tt0006500101', title: '', operation: 'a', status: 'received' },
      ],
    })
  })
  assert.deepEqual(await receiver.read('casa', 'ana'), [])
  assert.deepEqual(said, ['ready'])
  const [item] = [
    { id: 'tt0006500101', title: '', operation: 'a', status: 'received' },
  ] as const
  await receiver.accept('casa', { person: 'ana', name: 'Ana' }, item)
})

await test('the calendar sends the selected profile and device time zone outside saved gallery pages', async () => {
  const calendar = { vista: 'semana', todas: 'sim', tipo: 'anime' } as const
  const timeZone = new Intl.DateTimeFormat().resolvedOptions().timeZone
  const client = finderClient(async (action, body) => {
    assert.equal(action, 'explorar')
    assert.deepEqual(body, { person: 'bruno', calendar, timeZone })
    return { view: 'week', items: [] }
  })
  assert.equal((await client.calendar('bruno', calendar)).view, 'week')
})
