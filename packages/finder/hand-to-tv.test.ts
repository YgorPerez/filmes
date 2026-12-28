import assert from 'node:assert/strict'
import { test } from 'node:test'
import { handToTv, type HandStep } from './hand-to-tv.ts'
import type { Playback, TvAccepts } from './live.ts'
import { REPLACED, remoteLink } from './remote-link.ts'
import { watchOnTv, WHICH_TV } from './watch-on-tv.ts'

const sala = { id: 'aabbccdd', name: 'TV da sala' }
const quarto = { id: 'eeff0011', name: 'TV do quarto' }
const film = { film: 'tt9000102' }
const position = 754_000
const playing: Playback = {
  type: 'state',
  film: 'tt9000101',
  generation: 3,
  nonce: 'a',
  playing: true,
  position: 0,
  duration: 60_000,
}

/** A player on this device, in a Casa with these TVs open. */
function player(...tvs: (typeof sala)[]) {
  const sent: object[] = []
  const said: string[] = []
  const steps: HandStep[] = []
  const link = remoteLink(
    {
      open: () => undefined,
      send: (message) => void sent.push(message),
      close: () => undefined,
    },
    () => () => undefined,
  )
  const play = watchOnTv(link, {
    ask: () => assert.fail('asked under the player'),
    say: (words) => void said.push(words),
  })
  link.follow({ household: 'casa-do-bruno', person: 'iara' })
  link.receive({ type: 'tvs', tvs })
  const hand = handToTv(link, play, (step) => void steps.push(step))
  return {
    link,
    play,
    hand,
    said,
    sent: () => sent.splice(0),
    steps: () => steps.splice(0),
    last: () => steps.at(-1),
    connected: (accepts?: TvAccepts[], tv = sala) =>
      link.receive({ type: 'connected', tv: tv.id, name: tv.name, accepts }),
  }
}
/** One that already sent the film to a TV with nothing on. */
function handing(accepts?: TvAccepts[]) {
  const given = player(sala)
  given.connected(accepts)
  given.link.receive({ type: 'idle' })
  given.sent()
  given.hand.start({ ...film, position }, 'Maré Baixa')
  return given
}

void test('the film goes with its place, and this player waits for the TV to accept', () => {
  const { link, hand, sent, steps, connected } = player(sala)
  hand.start({ ...film, position }, 'Maré Baixa')
  assert.deepEqual(steps(), [
    { step: 'wait', words: 'Esperando TV da sala…', seconds: 15 },
  ])
  assert.deepEqual(sent(), [{ type: 'control', id: sala.id }])
  connected(['place'])
  link.receive({ type: 'idle' })
  assert.deepEqual(sent(), [{ type: 'title', ...film, position }])
  assert.deepEqual(steps(), [])
  link.receive({ type: 'title', answer: 'opening' })
  assert.deepEqual(steps(), [{ step: 'accepted' }])
  // It is over: nothing said later touches this player again.
  link.receive({ type: 'title', answer: 'opening' })
  link.receive({ type: 'tvs', tvs: [] })
  assert.deepEqual(steps(), [])
})

void test("a title's page asks for the TV in its own words, and sends no place", () => {
  const { link, hand, sent, last, connected } = player(sala, quarto)
  hand.start(film, 'Maré Baixa', WHICH_TV)
  assert.deepEqual(last(), {
    step: 'ask',
    title: 'Assistir em qual TV?',
    answers: ['TV da sala', 'TV do quarto'],
  })
  hand.answer(1)
  connected(['place'], quarto)
  link.receive({ type: 'idle' })
  assert.deepEqual(sent(), [
    { type: 'control', id: quarto.id },
    { type: 'title', ...film },
  ])
})

void test('an older TV gets the title without the place', () => {
  assert.deepEqual(handing().sent(), [{ type: 'title', ...film }])
})

void test('what the TV does not take leaves the film here, and says why', () => {
  for (const [answer, words] of [
    ['nobody', /escolha quem vai assistir/],
    ['declined', /não aceitou/],
  ] as const) {
    const { link, steps } = handing(['place'])
    steps()
    link.receive({ type: 'title', answer })
    const [step, ...more] = steps()
    assert.equal(step!.step, 'refused')
    assert.match((step as { words: string }).words, words)
    assert.equal((step as { reason: string }).reason, answer)
    assert.deepEqual(more, [])
  }
})

void test('for another profile it waits longer, for whoever is at the TV', () => {
  const { link, steps } = handing(['place'])
  steps()
  link.receive({ type: 'title', answer: 'asking' })
  assert.deepEqual(steps(), [
    {
      step: 'wait',
      words: 'Outro perfil está escolhido lá. Confirme na TV.',
      seconds: 120,
    },
  ])
  link.receive({ type: 'title', answer: 'opening' })
  assert.deepEqual(steps(), [{ step: 'accepted' }])
})

void test('a TV that goes away or never answers leaves the film here, and starts nothing later', () => {
  for (const gone of ['tvs', 'closed', 'late'] as const) {
    const { link, hand, steps, last } = handing(['place'])
    if (gone === 'tvs') link.receive({ type: 'tvs', tvs: [] })
    else if (gone === 'closed') link.receive({ type: 'closed' })
    else hand.late()
    assert.equal(last()!.step, 'refused', gone)
    assert.match(
      (last() as { words: string }).words,
      /TV da sala não respondeu/,
    )
    assert.equal(
      (last() as { reason: string }).reason,
      gone === 'late' ? 'no_answer' : 'away',
    )
    // Out of its control, the TV drops what it was still asking.
    assert.equal(link.state().tv, undefined)
    steps()
    link.receive({ type: 'tvs', tvs: [sala] })
    link.receive({ type: 'title', answer: 'opening' })
    assert.deepEqual(steps(), [])
  }
})

void test('she can give up while it waits', () => {
  const { link, hand, steps } = handing(['place'])
  steps()
  hand.cancel()
  assert.deepEqual(steps(), [])
  assert.equal(link.state().tv, undefined)
  link.receive({ type: 'title', answer: 'opening' })
  assert.deepEqual(steps(), [])
})

void test('given up before the TV was taken, the film goes nowhere later', () => {
  const { link, hand, sent, connected } = player(sala)
  hand.start({ ...film, position }, 'Maré Baixa')
  hand.cancel()
  sent()
  // She opens the remote afterwards.
  link.control(sala.id)
  connected(['place'])
  link.receive({ type: 'idle' })
  assert.deepEqual(sent(), [{ type: 'control', id: sala.id }])
})

void test('no TV open by then is said too', () => {
  const { hand, last } = player()
  hand.start({ ...film, position }, 'Maré Baixa')
  assert.deepEqual(last(), {
    step: 'refused',
    words: 'Nenhuma TV com o Finder aberto agora.',
    reason: 'no_tv',
  })
})

void test('with several TVs it asks which, over this player', () => {
  const { link, hand, sent, steps, connected } = player(sala, quarto)
  hand.start({ ...film, position }, 'Maré Baixa')
  assert.deepEqual(steps(), [
    {
      step: 'ask',
      title: 'Ver em qual TV?',
      answers: ['TV da sala', 'TV do quarto'],
    },
  ])
  hand.answer(1)
  assert.deepEqual(steps(), [
    { step: 'wait', words: 'Esperando TV do quarto…', seconds: 15 },
  ])
  assert.deepEqual(sent(), [{ type: 'control', id: quarto.id }])
  connected(['place'], quarto)
  link.receive({ type: 'idle' })
  assert.deepEqual(sent(), [{ type: 'title', ...film, position }])
})

void test('it asks before it takes the place of what plays there', () => {
  const { link, hand, sent, steps, connected } = player(sala)
  connected(['place'])
  link.receive(playing)
  sent()
  hand.start({ ...film, position }, 'Maré Baixa')
  assert.deepEqual(steps(), [
    {
      step: 'ask',
      title: 'Substituir o que está passando na TV?',
      text: 'Maré Baixa entra no lugar.',
      answers: ['Substituir na TV'],
    },
  ])
  hand.answer(0)
  assert.equal(steps()[0]!.step, 'wait')
  assert.deepEqual(sent(), [{ type: 'replace', ...film, position, nonce: 'a' }])
  link.receive({ type: 'idle' })
  assert.deepEqual(steps(), [])
  link.receive({ type: 'title', answer: 'opening' })
  assert.deepEqual(steps(), [{ step: 'accepted' }])
})

void test('dismissing the question leaves everything as it was', () => {
  const { link, hand, sent, steps, connected } = player(sala)
  connected(['place'])
  link.receive(playing)
  sent()
  hand.start({ ...film, position }, 'Maré Baixa')
  steps()
  hand.cancel()
  hand.answer(0)
  assert.deepEqual([steps(), sent()], [[], []])
  // Nothing was asked of the TV: it stays under control.
  assert.equal(link.state().tv?.id, sala.id)
})

void test('an older TV that replaces what plays says nothing: what it plays next is the answer', () => {
  const { link, hand, sent, steps, connected } = player(sala)
  connected()
  // The same film, already there at another place.
  link.receive({ ...playing, ...film })
  sent()
  hand.start({ ...film, position }, 'Maré Baixa')
  steps()
  hand.answer(0)
  // It may ask for a profile and its PIN, and does not say that it does.
  assert.deepEqual(steps().at(-1), {
    step: 'wait',
    words: 'Esperando TV da sala…',
    seconds: 120,
  })
  assert.deepEqual(sent(), [{ type: 'replace', ...film, nonce: 'a' }])
  link.receive({ ...playing, ...film, nonce: 'b' })
  assert.deepEqual(steps(), [])
  link.receive({ ...playing, ...film, nonce: 'c', generation: 4 })
  assert.deepEqual(steps(), [{ step: 'accepted' }])
})

void test('only a TV that answers has 15 seconds to start with nothing on', () => {
  for (const [accepts, seconds] of [
    [['place'], 15],
    [undefined, 120],
  ] as const) {
    const { link, hand, last, connected } = player(sala)
    hand.start({ ...film, position }, 'Maré Baixa')
    connected(accepts && [...accepts])
    link.receive({ type: 'ready', nonce: 'a' })
    assert.equal((last() as { seconds: number }).seconds, seconds)
  }
})

void test('a TV that is opening another title gives its place up to the film (#4921)', () => {
  const { link, hand, sent, steps, connected } = player(sala)
  connected(['place', 'replace'])
  link.receive({ type: 'idle', loading: { film: 'tt9000101' } })
  sent()
  hand.start({ ...film, position }, 'Maré Baixa')
  assert.equal(steps().at(-1)!.step, 'ask')
  assert.deepEqual(sent(), [])
  hand.answer(0)
  assert.equal(steps().at(-1)!.step, 'wait')
  assert.deepEqual(sent(), [
    { type: 'title', replace: true, ...film, position },
  ])
  link.receive({ type: 'title', answer: 'opening' })
  assert.deepEqual(steps(), [{ step: 'accepted' }])
})

void test('while it asks, what plays on the TV is not taken as its answer', () => {
  const { link, hand, steps, sent } = handing(['place', 'replace'])
  link.receive({ type: 'title', answer: 'busy' })
  assert.equal(steps().at(-1)!.step, 'ask')
  // The same film, which someone else opened there.
  link.receive({ ...playing, ...film })
  assert.deepEqual(steps(), [])
  sent()
  hand.cancel()
  assert.deepEqual(sent(), [])
})

void test('a film the TV gave up for another stays here, and this player says so', () => {
  const { link, steps } = handing(['place', 'replace'])
  link.receive({ type: 'title', answer: 'asking' })
  steps()
  link.receive({ type: 'tvs', tvs: [sala], replaced: film })
  assert.deepEqual(steps(), [
    { step: 'refused', words: REPLACED, reason: 'replaced' },
  ])
})

void test('Assistir na TV afterwards says its answers where it always did', () => {
  const { link, play, said, steps } = handing(['place'])
  link.receive({ type: 'title', answer: 'opening' })
  steps()
  play(film, 'Maré Baixa')
  link.receive({ type: 'title', answer: 'opening' })
  assert.deepEqual([said, steps()], [['Abrindo em TV da sala.'], []])
})

void test('choosing another Finder TV waits for that TV even while the phone controls one', () => {
  const { link, hand, connected, sent, steps } = player(sala, quarto)
  connected(['place'], sala)
  link.receive({ type: 'idle' })
  sent()
  hand.start({ ...film, position }, 'Maré Baixa', undefined, quarto.id)
  assert.deepEqual(sent(), [{ type: 'control', id: quarto.id }])
  assert.deepEqual(steps(), [
    { step: 'wait', words: 'Esperando TV do quarto…', seconds: 15 },
  ])
  connected(['place'], quarto)
  link.receive({ type: 'idle' })
  assert.deepEqual(sent(), [{ type: 'title', ...film, position }])
})
