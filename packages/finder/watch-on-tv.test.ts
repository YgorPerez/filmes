import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Playback, RemoteFrame, TvAccepts } from './live.ts'
import type { Question } from './question.ts'
import { playbackDetails } from './handoff.ts'
import { remoteLink } from './remote-link.ts'
import type { PlaybackPreferences } from './settings.ts'
import { titleFromPhone, tvBar, watchOnTv } from './watch-on-tv.ts'

const sala = { id: 'aabbccdd', name: 'TV da sala' }
const quarto = { id: 'eeff0011', name: 'TV do quarto' }
const preferences: PlaybackPreferences = {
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
  subtitleFont: 'archivo',
  subtitlePosition: 'bottom',
}
const film = { film: 'tt9000102' }
const episode = {
  film: 'tt9050703',
  episodeId: 'tt9050733',
  season: 2,
  episode: 1,
}
const playing: Playback = {
  type: 'state',
  film: 'tt9000101',
  generation: 3,
  nonce: 'a',
  playing: true,
  position: 0,
  duration: 60_000,
}

/** A phone whose Casa has these TVs open. */
function phone(...tvs: (typeof sala)[]) {
  const sent: object[] = []
  const said: string[] = []
  const asked: Question[] = []
  let now = 0
  const link = remoteLink(
    {
      open: () => undefined,
      send: (message) => void sent.push(message),
      close: () => undefined,
    },
    () => () => undefined,
  )
  const play = watchOnTv(
    link,
    {
      ask: (question) => void asked.push(question),
      say: (words) => void said.push(words),
    },
    () => now,
  )
  link.follow({ household: 'casa-do-bruno', person: 'iara' })
  link.receive({ type: 'tvs', tvs })
  return {
    link,
    play,
    asked,
    said,
    pass: (seconds: number) => void (now += seconds * 1000),
    sent: () => sent.splice(0),
    connected: (tv = sala, accepts?: TvAccepts[]) =>
      link.receive({ type: 'connected', tv: tv.id, name: tv.name, accepts }),
  }
}

void test('a TV with nothing open gets the title, once the phone controls it', () => {
  const { link, play, sent, said, asked, connected } = phone(sala)
  play(episode, 'T2E1')
  assert.deepEqual(sent(), [{ type: 'control', id: sala.id }])
  connected()
  assert.deepEqual(sent(), [])
  link.receive({ type: 'idle' })
  assert.deepEqual(sent(), [{ type: 'title', ...episode }])
  link.receive({ type: 'idle' })
  assert.deepEqual(sent(), [])
  // In control already: at once.
  play(film, 'Maré Baixa')
  assert.deepEqual(sent(), [{ type: 'title', ...film }])
  assert.deepEqual([said, asked], [[], []])
})

void test('the phone says what the TV did with the title', () => {
  const { link, play, said, connected } = phone(sala)
  connected()
  link.receive({ type: 'idle' })
  play(film, 'Maré Baixa')
  for (const [answer, words] of [
    ['opening', /^Abrindo em TV da sala/],
    ['asking', /Confirme na TV/],
    ['nobody', /escolha quem vai assistir/],
    ['declined', /não aceitou/],
  ] as const) {
    link.receive({ type: 'title', answer })
    assert.match(said.at(-1)!, words)
  }
  // Nothing else repeats the last answer.
  link.receive({ type: 'tvs', tvs: [sala, quarto] })
  assert.equal(said.length, 4)
})

void test('a TV that waits for a title starts it', () => {
  const { link, play, sent, connected } = phone(sala)
  connected()
  link.receive({ type: 'ready', nonce: 'n' })
  sent()
  play(film, 'Maré Baixa')
  assert.deepEqual(sent(), [{ type: 'start', ...film, nonce: 'n' }])
})

void test('it asks before it replaces what is on, and only then sends', () => {
  const { link, play, sent, asked, connected } = phone(sala)
  connected()
  link.receive(playing)
  sent()
  play(film, 'Maré Baixa')
  assert.deepEqual(sent(), [])
  assert.match(asked[0]!.title, /Substituir/)
  assert.match(asked[0]!.text!, /Maré Baixa/)
  link.receive({ ...playing, position: 2500, nonce: 'b' })
  asked[0]!.answers[0]!.onPress()
  assert.deepEqual(sent(), [{ type: 'replace', ...film, nonce: 'b' }])
})

/** What a TV has when another title is sent: none of these refuses it. */
const loading = { film: 'tt9000101' }
const busy: Record<string, Exclude<RemoteFrame, { type: 'closed' }>> = {
  opening: { type: 'idle', loading },
  playing,
  'opening, though it takes a start': { type: 'ready', nonce: 'n', loading },
}
for (const [what, frame] of Object.entries(busy))
  void test(`a TV that is ${what} asks here, and one yes replaces whatever it has by then`, () => {
    const { link, play, sent, said, asked, connected } = phone(sala)
    connected(sala, ['place', 'replace'])
    link.receive(frame)
    sent()
    play({ ...film, position: 5000 }, 'Maré Baixa')
    assert.deepEqual([sent(), said], [[], []])
    assert.equal(asked[0]!.title, 'Substituir o que está passando na TV?')
    // The first title changed state meanwhile, or another took its place.
    link.receive({ ...playing, film: 'tt9000103', generation: 4, nonce: 'b' })
    asked[0]!.answers[0]!.onPress()
    assert.deepEqual(sent(), [
      { type: 'title', replace: true, ...film, position: 5000 },
    ])
    assert.deepEqual(said, [])
  })

void test('a TV that got busy as the title went asks here too', () => {
  const { link, play, sent, said, asked, connected } = phone(sala)
  connected(sala, ['place', 'replace'])
  link.receive({ type: 'idle' })
  sent()
  play(film, 'Maré Baixa')
  assert.deepEqual(sent(), [{ type: 'title', ...film }])
  link.receive({ type: 'title', answer: 'busy' })
  assert.deepEqual(said, [])
  asked[0]!.answers[0]!.onPress()
  assert.deepEqual(sent(), [{ type: 'title', replace: true, ...film }])
})

void test('an older TV replaces what it plays by then, whatever that is', () => {
  const { link, play, sent, asked, connected } = phone(sala)
  connected()
  link.receive(playing)
  sent()
  play(film, 'Maré Baixa')
  link.receive({ ...playing, film: 'tt9000103', generation: 4, nonce: 'b' })
  asked[0]!.answers[0]!.onPress()
  assert.deepEqual(sent(), [{ type: 'replace', ...film, nonce: 'b' }])
})

void test('an older TV that asks something else as it opens is left by Voltar, and no other button is pressed', () => {
  const { link, play, sent, asked, connected } = phone(sala)
  const choices = ['Assistir em inglês', 'Ajustes de reprodução']
  connected()
  link.receive({ type: 'screen', at: 'player' })
  link.receive({ type: 'idle', loading: { ...loading, choices } })
  sent()
  play(film, 'Maré Baixa')
  asked[0]!.answers[0]!.onPress()
  assert.deepEqual(sent(), [
    { type: 'key', key: 'back', action: 'down' },
    { type: 'key', key: 'back', action: 'up' },
  ])
  link.receive({ type: 'idle' })
  link.receive({ type: 'screen', at: 'app' })
  assert.deepEqual(sent(), [{ type: 'title', ...film }])
})

void test('an older TV that is opening a title is told to leave it, and then gets this one', () => {
  const { link, play, sent, asked, connected } = phone(sala)
  const choices = ['Jogar', 'Cancelar']
  connected()
  link.receive({ type: 'screen', at: 'player' })
  link.receive({ type: 'idle', loading: { ...loading, choices } })
  sent()
  play(film, 'Maré Baixa')
  assert.deepEqual(sent(), [])
  asked[0]!.answers[0]!.onPress()
  assert.deepEqual(sent(), [{ type: 'choose', value: 'Cancelar' }])
  link.receive({ type: 'idle', loading: { ...loading, choices } })
  link.receive({ type: 'idle' })
  assert.deepEqual(sent(), [])
  link.receive({ type: 'screen', at: 'app' })
  assert.deepEqual(sent(), [{ type: 'title', ...film }])
  link.receive({ type: 'idle' })
  assert.deepEqual(sent(), [])
})

void test('an older TV that says nothing of what it opens gives it up once it plays, and not much later', () => {
  for (const [seconds, frames] of [
    [20, [{ type: 'replace', ...film, nonce: 'a' }]],
    [61, []],
  ] as const) {
    const { link, play, sent, asked, connected, pass } = phone(sala)
    connected()
    link.receive({ type: 'screen', at: 'player' })
    link.receive({ type: 'idle' })
    sent()
    play(film, 'Maré Baixa')
    asked[0]!.answers[0]!.onPress()
    assert.deepEqual(sent(), [])
    pass(seconds)
    link.receive(playing)
    assert.deepEqual(sent(), frames)
  }
})

void test('an older TV that refuses even so says how to go on', () => {
  const { link, play, said, asked, connected } = phone(sala)
  connected()
  link.receive(playing)
  play(film, 'Maré Baixa')
  asked[0]!.answers[0]!.onPress()
  link.receive({ type: 'title', answer: 'busy' })
  assert.match(said.at(-1)!, /Feche o título na TV/)
  assert.equal(asked.length, 1)
})

void test('whoever sent the title hears that another took its place, once', () => {
  const { link, play, connected } = phone(sala)
  connected(sala, ['place', 'replace'])
  link.receive({ type: 'idle' })
  const listed = (replaced?: object) =>
    link.receive({ type: 'tvs', tvs: [sala], replaced } as Parameters<
      typeof link.receive
    >[0])
  // The title of another page of this browser.
  listed(film)
  assert.equal(link.state().notice, undefined)
  play({ ...episode, position: 5000 }, 'T2E1')
  listed(film)
  assert.equal(link.state().notice, undefined)
  listed(episode)
  assert.match(link.state().notice!, /substituído/)
  play(film, 'Maré Baixa')
  assert.equal(link.state().notice, undefined)
  listed(episode)
  assert.equal(link.state().notice, undefined)
})

void test('with several TVs it asks which, and the one in control goes first', () => {
  const { link, play, sent, asked, connected } = phone(sala, quarto)
  play(film, 'Maré Baixa')
  assert.deepEqual(sent(), [])
  assert.deepEqual(
    asked[0]!.answers.map(({ text }) => text),
    ['TV da sala', 'TV do quarto'],
  )
  asked[0]!.answers[1]!.onPress()
  assert.deepEqual(sent(), [{ type: 'control', id: quarto.id }])
  connected(quarto)
  link.receive({ type: 'idle' })
  assert.deepEqual(sent(), [{ type: 'title', ...film }])
  play(film, 'Maré Baixa')
  assert.equal(asked.length, 1)
})

void test('a TV that closed meanwhile plays nothing later', () => {
  for (const gone of ['tvs', 'closed'] as const) {
    const { link, play, sent, said, connected } = phone(sala)
    play(film, 'Maré Baixa')
    link.receive(gone === 'tvs' ? { type: 'tvs', tvs: [] } : { type: 'closed' })
    assert.match(said[0]!, /TV da sala não respondeu/)
    link.receive({ type: 'tvs', tvs: [sala] })
    sent()
    connected()
    link.receive({ type: 'idle' })
    assert.deepEqual(sent(), [])
  }
})

void test('the bar names the TV in control, the only one open, or how many', () => {
  const tvs = [sala, quarto]
  assert.equal(tvBar({}), undefined)
  assert.equal(tvBar({ tvs: [] }), undefined)
  assert.deepEqual(tvBar({ tvs: [sala] }), {
    title: 'Controlar a TV',
    detail: 'TV da sala',
    take: sala.id,
  })
  assert.deepEqual(tvBar({ tvs }), {
    title: 'Controlar uma TV',
    detail: '2 abertas',
  })
  assert.deepEqual(tvBar({ tvs, tv: quarto }), {
    title: 'Controlando a TV',
    detail: 'TV do quarto',
  })
})

void test('the TV opens the title for whoever is chosen on it, or says why not', () => {
  const sent = {
    type: 'title',
    ...episode,
    chooser: 'iara',
    controller: 'celular',
  } as const
  const profile = (person: string) => ({
    person,
    name: person,
    playbackProfile: preferences,
  })
  const listed = (id: string) => ({
    id,
    title: 'Título ' + id,
    backdrop: 'https://image.example/' + id,
    logo: 'https://image.example/logo/' + id,
  })
  const [iara, bruno] = [profile('iara'), profile('bruno')]
  const shell = {
    household: 'casa-do-bruno',
    viewers: [iara, bruno],
    chooser: iara,
    shelf: {
      films: [listed('tt9000101')],
      rows: [{ title: 'Alta', films: [listed('tt9000101')] }],
      series: [listed('tt9050703')],
    },
  }
  assert.deepEqual(titleFromPhone(sent, undefined), { answer: 'nobody' })
  assert.deepEqual(titleFromPhone(sent, shell), {
    answer: 'opening',
    viewing: {
      household: 'casa-do-bruno',
      attendees: ['iara', 'bruno'],
      chooser: 'iara',
      playbackProfile: preferences,
      // What the TV lists has its name, wide image and logo while it opens (#3182).
      films: [listed('tt9000101'), listed('tt9050703')].map(playbackDetails),
      cast: sent,
    },
  })
  assert.partialDeepStrictEqual(titleFromPhone(sent, shell), {
    viewing: {
      films: [{ logo: 'https://image.example/logo/tt9000101' }, {}],
    },
  })
  assert.partialDeepStrictEqual(
    titleFromPhone(sent, { ...shell, chooser: bruno }),
    { answer: 'asking', viewing: { chooser: 'bruno', cast: sent } },
  )
})
