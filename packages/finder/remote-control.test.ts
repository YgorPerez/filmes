import assert from 'node:assert/strict'
import { test } from 'node:test'
import { liveController, playbackSteps, type Playback } from './live.ts'
import {
  chooseFace,
  episodeOf,
  FIRST_FACES,
  followTv,
  playbackLists,
  remoteKeys,
  remoteNow,
  shownFace,
  skipStep,
  titlePage,
  volumeNote,
  whereItPlays,
} from './remote-control.ts'
import { remoteLink } from './remote-link.ts'

function keypad() {
  const sent: object[] = []
  let every: (() => void) | undefined
  let now = 0
  const keys = remoteKeys(
    (frame) => void sent.push(frame),
    (run) => {
      every = run
      return () => (every = undefined)
    },
    () => now,
  )
  return {
    keys,
    said: () => sent.splice(0),
    renew: () => every?.(),
    later: (ms: number) => void (now += ms),
  }
}
const key = (name: string, action: string) => ({
  type: 'key',
  key: name,
  action,
})

void test('a held key is said again until she lets it go', () => {
  const { keys, said, renew } = keypad()
  keys.down('left')
  renew()
  assert.deepEqual(said(), [key('left', 'down'), key('left', 'down')])
  keys.up('left')
  renew()
  assert.deepEqual(said(), [key('left', 'up')])
  keys.up('left')
  assert.deepEqual(said(), [])
})

void test('Voltar, OK and Início are said once however long she holds them', () => {
  const { keys, said, renew } = keypad()
  for (const name of ['back', 'ok', 'home'] as const) {
    keys.down(name)
    renew()
    renew()
    assert.deepEqual(said(), [key(name, 'down')])
    keys.up(name)
    assert.deepEqual(said(), [key(name, 'up')])
  }
})

void test('another key lets go of the first, and leaving the page of any', () => {
  const { keys, said } = keypad()
  keys.down('left')
  keys.down('up')
  assert.deepEqual(said(), [
    key('left', 'down'),
    key('left', 'up'),
    key('up', 'down'),
  ])
  keys.up('left')
  keys.release()
  assert.deepEqual(said(), [key('up', 'up')])
})

void test('the screen reader presses a key with no touch, and a touch counts once', () => {
  const { keys, said, later } = keypad()
  keys.press('ok')
  assert.deepEqual(said(), [key('ok', 'down'), key('ok', 'up')])
  keys.down('ok')
  // React Native can say the press before the finger is up, or after.
  keys.press('ok')
  keys.up('ok')
  keys.press('ok')
  assert.deepEqual(said(), [key('ok', 'down'), key('ok', 'up')])
  later(1000)
  keys.press('ok')
  assert.equal(said().length, 2)
})

const playing: Playback = {
  type: 'state',
  film: 'tt9000102',
  generation: 1,
  nonce: 'a',
  playing: true,
  position: 2000,
  duration: 60000,
}

void test('the lists name the audios, the subtitles and the sources, and choose by number', () => {
  const sent: object[] = []
  const remote = liveController((frame) => sent.push(frame))
  const state = {
    ...playing,
    audio: [1, 2],
    audioNames: ['Inglês', 'Português'],
    selectedAudio: 2,
    subtitles: [1, 2, 3],
    subtitleNames: ['Português', 'Português', ''],
    selectedSubtitles: 0,
    sources: [1],
    source: 1,
  }
  remote.receive(state)
  const lists = playbackLists(state, remote)
  assert.deepEqual(
    lists.map(({ icon, label, options }) => [
      icon,
      label,
      options.map((o) => o.label + (o.selected ? ' ✓' : '')),
    ]),
    [
      ['voice', 'Voz', ['Inglês', 'Português ✓']],
      // Two of one name keep the number that tells them apart.
      [
        'subtitles',
        'Legenda',
        ['Desligada ✓', 'Português · 1', 'Português · 2', 'Legenda 3'],
      ],
      ['source', 'Fonte', ['Fonte 1 ✓']],
    ],
  )
  lists[1]!.options[1]!.run()
  assert.deepEqual(sent, [{ type: 'subtitles', value: 1, nonce: 'a' }])
  assert.deepEqual(playbackLists(playing, remote), [])
})

void test('the remote says why the volume does not change', () => {
  const volume = { fixed: false, level: 3, max: 15, muted: false }
  assert.equal(volumeNote(volume), undefined)
  assert.equal(
    volumeNote({ ...volume, fixed: true }),
    'Esta TV não deixa o Finder mudar o volume. Use o controle da TV.',
  )
  assert.equal(
    volumeNote({ ...volume, unconfirmed: true }),
    'A TV não confirmou a mudança. Se o som não mudou, use o controle da TV ou da caixa de som.',
  )
})

void test('the link keeps where the TV is apart from what it plays', () => {
  const link = remoteLink(
    { open: () => {}, send: () => {}, close: () => {} },
    () => () => {},
  )
  const screen = { type: 'screen' as const, at: 'player' as const }
  link.follow({ household: 'casa-do-bruno', person: 'iara' })
  link.receive({ type: 'connected', tv: 'a', name: 'TV da sala' })
  link.receive(screen)
  link.receive(playing)
  assert.deepEqual(link.state().screen, screen)
  assert.deepEqual(link.state().frame, playing)
  link.receive({ type: 'closed' })
  assert.equal(link.state().screen, undefined)
})

void test('the remote shows the field and the title of the TV, and waits for it to speak', () => {
  const shown = (...given: Parameters<typeof remoteNow>) => {
    const { field, playing, waiting, idle } = remoteNow(...given)
    return { field, playing, waiting, idle }
  }
  const quiet = {
    field: undefined,
    playing: undefined,
    waiting: false,
    idle: false,
  }
  const app = { type: 'screen' as const, at: 'app' as const }
  const field = { secret: true, numeric: true, label: 'PIN de Ana' }
  assert.deepEqual(shown(), { ...quiet, waiting: true })
  assert.deepEqual(shown(app), { ...quiet, idle: true })
  assert.deepEqual(shown({ ...app, field }), { ...quiet, field })
  assert.deepEqual(shown({ ...app, at: 'player' }, playing), {
    ...quiet,
    playing,
  })
  // An older TV reports what it plays and never its screen.
  assert.deepEqual(shown(undefined, playing), {
    ...quiet,
    playing,
    waiting: true,
  })
  // The last report outlives the player it came from.
  assert.deepEqual(shown(app, playing), { ...quiet, idle: true })
  assert.deepEqual(shown({ ...app, at: 'player' }, { type: 'idle' }), {
    ...quiet,
    idle: true,
  })
})

void test('the remote opens on the player while the TV plays, and on the keys when nothing does', () => {
  const app = { type: 'screen' as const, at: 'app' as const }
  const player = { ...app, at: 'player' as const }
  const field = { secret: true, numeric: true, label: 'PIN de Ana' }
  let faces = FIRST_FACES
  /** What the TV says next, and the face it leaves on the screen. */
  const says = (...now: Parameters<typeof remoteNow>) => {
    faces = followTv(faces, ...now)
    return shownFace(faces, remoteNow(...now))
  }
  const press = (...now: Parameters<typeof remoteNow>) => {
    const tv = remoteNow(...now)
    faces = chooseFace(faces, tv)
    return shownFace(faces, tv)
  }
  assert.equal(says(), 'keys')
  assert.equal(says(app), 'keys')
  assert.equal(says(player, playing), 'player')
  // The PIN the player asks for, and back after it.
  assert.equal(says({ ...player, field }, playing), 'keys')
  assert.equal(says(player, playing), 'player')
  // Her own choice lasts through a field, and through the next source.
  assert.equal(press(player, playing), 'keys')
  assert.equal(says(player, { ...playing, position: 3000 }), 'keys')
  assert.equal(says({ ...player, field }, playing), 'keys')
  // Over the field she can still go to the player, for that field alone.
  assert.equal(press({ ...player, field }, playing), 'player')
  assert.equal(says({ ...player, field }, playing), 'player')
  assert.equal(says(player, playing), 'keys')
  assert.equal(says(player, { type: 'idle' }), 'keys')
  assert.equal(says(player, playing), 'keys')
  // Another film starts on the player again.
  assert.equal(says(app, { type: 'idle' }), 'keys')
  assert.equal(says(player, playing), 'player')
  assert.equal(says({ ...player, field }, playing), 'keys')
})

void test('the remote stays on the player while the TV loads a title, and hears which', () => {
  const player = { type: 'screen' as const, at: 'player' as const }
  const title = { film: 'tt9050701', episodeId: 'tt9050712' }
  const loading = { ...title, season: 1, episode: 2 }
  // Changing the source, and opened by a phone's title.
  for (const type of ['idle', 'ready'] as const) {
    const frame = { type, nonce: 'a', loading }
    const now = remoteNow(player, frame)
    assert.deepEqual(now.loading, loading)
    assert.equal(now.idle, false)
    assert.equal(shownFace(FIRST_FACES, now), 'player')
    // The keys, if she chose them, and a field all the same.
    assert.equal(shownFace(chooseFace(FIRST_FACES, now), now), 'keys')
    const field = { secret: true, numeric: true, label: 'PIN de Ana' }
    const asked = remoteNow({ ...player, field }, frame)
    assert.equal(shownFace(FIRST_FACES, asked), 'keys')
  }
  // The last report outlives the player it came from.
  const closed = remoteNow({ ...player, at: 'app' }, { type: 'idle', loading })
  assert.equal(closed.loading, undefined)
  assert.equal(shownFace(FIRST_FACES, closed), 'keys')
})

void test('a film that waits for its only file is controlled beside the buttons of the loading screen', () => {
  const player = { type: 'screen' as const, at: 'player' as const }
  const film = 'tt9050701'
  const held = {
    type: 'state' as const,
    film,
    generation: 1,
    playing: true,
    buffering: true,
    position: 60_000,
    duration: 600_000,
    nonce: 'a',
  }
  const choices = ['Escolher fonte', 'Cancelar']
  const frame = { type: 'idle' as const, loading: { film, choices, held } }
  const now = remoteNow(player, frame)
  assert.deepEqual(now.playing, held)
  assert.deepEqual(now.loading?.choices, choices)
  assert.equal(shownFace(FIRST_FACES, now), 'player')
  assert.equal(remoteNow({ ...player, at: 'app' }, frame).playing, undefined)
  const sent: object[] = []
  const remote = liveController((said) => sent.push(said))
  remote.receive(frame)
  remote.command(now.playing, 'seek', 90_000)
  assert.deepEqual(sent, [{ type: 'seek', nonce: 'a', position: 90_000 }])
  // A TV from before says the title and the buttons alone.
  const older = remoteNow(player, { type: 'idle', loading: { film, choices } })
  assert.equal(older.playing, undefined)
  assert.deepEqual(older.loading?.choices, choices)
})

void test('the remote says where the title plays, and that the TV loads it', () => {
  assert.equal(whereItPlays('TV da sala'), 'Tocando na TV da sala')
  assert.equal(
    whereItPlays('Chromecast da sala'),
    'Tocando no Chromecast da sala',
  )
  assert.equal(whereItPlays('TV da sala', true), 'Carregando na TV da sala…')
})

void test('each step of the player has the icon of the player, and the countdown keeps its two', () => {
  const remote = liveController(() => {})
  const steps = (state: Partial<Playback>) =>
    playbackSteps({ ...playing, ...state }, remote).map(({ icon, label }) => [
      icon,
      label,
    ])
  assert.deepEqual(steps({ hasNext: true }), [
    ['back', 'Voltar 10 s'],
    ['pause', 'Pausar'],
    ['forward', 'Avançar 10 s'],
    ['next', 'Próximo episódio'],
  ])
  assert.deepEqual(steps({ playing: false })[1], ['play', 'Reproduzir'])
  assert.deepEqual(steps({ countdown: true }), [
    ['cancel', 'Cancelar contagem'],
    ['next', 'Próximo episódio'],
  ])
})

void test('an episode is known by its code, and by its name once it is read', () => {
  const state = { ...playing, episodeId: 'tt2', season: 1, episode: 2 }
  const episodes = [
    { episode: 'tt1', title: 'Plataforma 1' },
    { episode: 'tt2', title: 'Plataforma 2' },
  ]
  assert.equal(episodeOf(state, episodes), 'T1E2 · Plataforma 2')
  assert.equal(episodeOf(state, []), 'T1E2')
  assert.equal(episodeOf(state), 'T1E2')
  assert.equal(episodeOf(playing, episodes), undefined)
})

void test('a mark is skipped while the TV offers it, to where the TV says it ends', () => {
  const sent: object[] = []
  const remote = liveController((frame) => sent.push(frame))
  const state = { ...playing, skip: { label: 'Pular abertura', to: 30000 } }
  remote.receive(state)
  const skip = skipStep(state, remote)
  assert.equal(skip?.label, 'Pular abertura')
  skip?.run()
  assert.deepEqual(sent, [{ type: 'seek', position: 30000, nonce: 'a' }])
  assert.equal(skipStep(playing, remote), undefined)
  assert.equal(skipStep({ ...state, countdown: true }, remote), undefined)
})

void test('the page of what plays opens on its episode, once this device read the title', () => {
  const title = { title: 'Estação Norte' }
  assert.deepEqual(titlePage(playing, title), {
    id: 'tt9000102',
    show: false,
    code: undefined,
  })
  const episode = { ...playing, episodeId: 'tt9050713', season: 2, episode: 1 }
  assert.deepEqual(titlePage(episode, title), {
    id: 'tt9000102',
    show: true,
    code: 'T2E1',
  })
  assert.equal(titlePage(episode), undefined)
})
