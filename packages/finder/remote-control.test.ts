import assert from 'node:assert/strict'
import { test } from 'node:test'
import { liveController, type Playback } from './live.ts'
import {
  playbackLists,
  remoteKeys,
  remoteNow,
  volumeNote,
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
    subtitles: [1],
    subtitleNames: ['Português'],
    selectedSubtitles: 0,
    sources: [1],
    source: 1,
  }
  remote.receive(state)
  const lists = playbackLists(state, remote)
  assert.deepEqual(
    lists.map(({ label, options }) => [
      label,
      options.map((o) => o.label + (o.selected ? ' ✓' : '')),
    ]),
    [
      ['Áudio', ['Áudio 1 · Inglês', 'Áudio 2 · Português ✓']],
      ['Legenda', ['Sem legendas ✓', 'Legenda 1 · Português']],
      ['Fonte', ['Fonte 1 ✓']],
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
