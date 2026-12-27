import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Playback } from './live.ts'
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
  const link = remoteLink(
    {
      open: () => undefined,
      send: (message) => void sent.push(message),
      close: () => undefined,
    },
    () => () => undefined,
  )
  const play = watchOnTv(link, {
    ask: (question) => void asked.push(question),
    say: (words) => void said.push(words),
  })
  link.follow({ household: 'casa-do-bruno', person: 'iara' })
  link.receive({ type: 'tvs', tvs })
  return {
    link,
    play,
    asked,
    said,
    sent: () => sent.splice(0),
    connected: (tv = sala) =>
      link.receive({ type: 'connected', tv: tv.id, name: tv.name }),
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
    ['busy', /já está abrindo/],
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

void test('an answer to a question about another title replaces nothing', () => {
  const { link, play, sent, said, asked, connected } = phone(sala)
  connected()
  link.receive(playing)
  sent()
  play(film, 'Maré Baixa')
  link.receive({ ...playing, film: 'tt9000103', generation: 4, nonce: 'b' })
  asked[0]!.answers[0]!.onPress()
  assert.deepEqual(sent(), [])
  assert.match(said.at(-1)!, /mudou/)
})

void test('a TV whose player is still opening is left alone', () => {
  const { link, play, sent, said, connected } = phone(sala)
  connected()
  link.receive({ type: 'screen', at: 'player' })
  link.receive({ type: 'idle' })
  sent()
  play(film, 'Maré Baixa')
  assert.deepEqual(sent(), [])
  assert.match(said[0]!, /já está abrindo/)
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
