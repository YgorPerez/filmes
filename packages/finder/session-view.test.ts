import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import {
  groupReasons,
  publicReason,
  personReasons,
  reasonSides,
  rowReason,
  sharedLines,
  strongestLine,
  cardNotes,
  inviteWords,
  tellFirst,
  sharedAnswer,
  currentReaction,
  voteLabel,
  sharedSides,
  reactionOptions,
  practiceSteps,
  practiceCue,
  tryPractice,
  starterFirst,
  sharedVoting,
  keepsFollowing,
  missingOf,
  missingVotes,
  tonightCaption,
  type SessionView,
} from './session-view.ts'

const members = [
  { person: 'bruno', name: 'Bruno', voted: true },
  { person: 'iara', name: 'Iara', voted: false },
  { person: 'teo', name: 'Teo', voted: false },
]

void test('the Casa reads who still owes her Votos by name', () => {
  assert.equal(
    missingVotes(missingOf(members, null)),
    'Faltam os Votos de Iara e Teo.',
  )
})

void test('a Presente who looks reads her own Voto first', () => {
  assert.equal(
    missingVotes(missingOf(members, 'iara')),
    'Falta o seu Voto e o de Teo.',
  )
  assert.equal(
    missingVotes(missingOf(members.slice(0, 2), 'iara')),
    'Falta o seu Voto.',
  )
})

void test('nobody owes a Voto: nothing to say', () => {
  assert.equal(missingVotes(missingOf(members.slice(0, 1), null)), '')
})

void test('tonight says match, confirmed or suggested', () => {
  const film = { film: 'tt1', title: 'Cais' }
  assert.equal(tonightCaption(film), 'Hoje é este?')
  assert.equal(tonightCaption({ ...film, confirmed: true }), 'Hoje é este')
  assert.equal(
    tonightCaption({ ...film, confirmed: true, match: true }),
    'Deu match',
  )
})

void test('the invite says where to type the code', () => {
  const invite = {
    url: 'https://cinema.temestudo.cloud/participar?sessao=x&chave=y',
    code: 'QH63Z6',
  }
  assert.equal(
    inviteWords(invite),
    'Abra cinema.temestudo.cloud/participar e digite este código:',
  )
})

void test('telling comes first once the night is over', () => {
  const view = { open: true, date: '2026-11-20' }
  assert.equal(tellFirst(view, '2026-11-20'), false)
  assert.equal(tellFirst(view, '2026-11-21'), true)
  assert.equal(tellFirst({ ...view, open: false }, '2026-11-20'), true)
})

void test('a card says who nominated it and what it broke of the request', () => {
  assert.deepEqual(cardNotes({}), [])
  assert.deepEqual(
    cardNotes({ nomination: 'indicado por Teo', outsideRequest: 'de 1951' }),
    ['indicado por Teo', 'Fora do pedido: de 1951'],
  )
})

void test('a device stops asking once tonight is confirmed or the Sessão was told', () => {
  const view = { open: true } as SessionView
  assert.equal(keepsFollowing(view), true)
  const tonight = { film: 'tt1', title: 'Cais', confirmed: true } as const
  assert.equal(keepsFollowing({ ...view, tonight }), false)
  assert.equal(keepsFollowing({ ...view, open: false }), false)
})

void test('choosing Teo first keeps the remaining Presentes in order and cannot add a voter', () => {
  assert.deepEqual(
    starterFirst(members, 'teo').map((m) => m.person),
    ['teo', 'bruno', 'iara'],
  )
  assert.deepEqual(starterFirst(members, 'other'), members)
})

void test('practice only advances on the requested action and clears mistakes between steps', () => {
  const steps = practiceSteps
  const first = { at: 0, errors: 0, hint: '' }
  assert.equal(practiceCue(first, false), 'demonstrate')
  assert.equal(practiceCue(first, true), 'still')
  const wrong = tryPractice(first, 'no')!
  assert.equal(wrong.hint, 'Tente para a direita.')
  assert.equal(
    tryPractice(first, 'no', 'remote')?.hint,
    'Selecione Topo com o controle.',
  )
  const short = tryPractice(wrong, 'short')!
  assert.deepEqual(short, { at: 0, errors: 2, hint: 'Arraste um pouco mais' })
  assert.equal(practiceCue(wrong, false), 'wait')
  assert.equal(practiceCue(short, false), 'demonstrate')
  assert.equal(practiceCue(short, true), 'still')
  assert.equal(practiceCue(tryPractice(short, 'no')!, false), 'wait')
  assert.deepEqual(tryPractice(short, 'willing'), { ...first, at: 1 })
  assert.deepEqual(
    steps.map((step) => step.vote),
    ['willing', 'no', 'want', 'seen', 'love', 'willing'],
  )
  const reaction = { ...first, at: 4 }
  assert.equal(tryPractice(reaction, 'like')?.hint, 'Toque em Gostei muito.')
  const rewatch = tryPractice(reaction, 'love')!
  assert.equal(rewatch.at, 5)
  assert.equal(
    tryPractice(rewatch, 'want', 'remote')?.hint,
    'Selecione Topo com o controle.',
  )
  assert.equal(tryPractice(rewatch, 'willing'), null)
})

void test('starter summarizes the real deck without setting an impossible goal', () => {
  assert.equal(
    sharedVoting.plan({ size: 14, goal: 4 }),
    '14 títulos · meta de 4 aceites',
  )
  assert.equal(
    sharedVoting.plan({ size: 1, goal: 3 }),
    '1 título · aceite se quiser',
  )
})

void test('a remote can back out of rewatch or complete one combined answer', () => {
  assert.equal(sharedAnswer('vote', sharedSides.vote.down), 'reaction')
  assert.equal(sharedAnswer('reaction', sharedSides.reaction.up), 'rewatch')
  assert.equal(sharedAnswer('reaction', sharedSides.reaction.right), 'like')
  assert.equal(sharedAnswer('rewatch', sharedSides.rewatch.down), 'reaction')
  assert.equal(sharedAnswer('rewatch', sharedSides.rewatch.left), 'love')
  assert.equal(sharedAnswer('rewatch', sharedSides.rewatch.up), 'love-want')
  assert.equal(
    sharedAnswer('rewatch', sharedSides.rewatch.right),
    'love-willing',
  )
})

void test('the phone and remote preview the proposed rating in each direction', () => {
  const sides = sharedSides.proposal
  assert.deepEqual(
    [sides.up, sides.right, sides.left, sides.down].map((vote) =>
      voteLabel(vote, 'proposal'),
    ),
    [
      'Gostei muito · 4,5\u00a0estrelas',
      'Gostei · 3,5\u00a0estrelas',
      'Não gostei · 2\u00a0estrelas',
      'Odiei · 1\u00a0estrela',
    ],
  )
  assert.equal(voteLabel('love', 'reaction'), 'Gostei muito')
})

void test('Por que para nós includes only catalog facts and the shared exception (#2358)', () => {
  const film = {
    id: 'tt1',
    chips: ['2020', '1h45', 'Drama'],
    imdbRatingText: '8,2',
    votesText: '2 mil',
    awards: ['Palma de Ouro'],
    critics: ['92% no Rotten Tomatoes'],
    curatedLists: ['na Criterion Collection'],
    outsideRequest: 'de 2020',
    lines: [{ text: 'Segredo', people: ['iara', 'bruno'] }],
    speech: 'Evitar assunto pessoal',
    notes: ['Outro segredo'],
    seen: ['bruno'],
    predictedRatings: [{ person: 'iara', value: 9 }],
    householdList: 'Iara pôs',
    reactions: [{ comment: 'Privado' }],
  }
  const session = {
    request: { parts: ['leve', 'nota 7'], floor: 'nota 7', speech: 'privado' },
    tonight: { allYes: ['tt1'] },
  }
  // An anime film says so; a Série's own line already does (#3188).
  assert.ok(
    groupReasons({ ...film, anime: true }, session).includes(
      'Anime · 2020 · 1h45 · Drama',
    ),
  )
  const show = 'anime · 2 temporadas · episódios de ~24 min'
  assert.ok(
    groupReasons({ ...film, anime: true, show }, session).includes(
      `2020 · 1h45 · Drama · ${show}`,
    ),
  )
  assert.deepEqual(groupReasons(film, session), [
    'Todos toparam este título.',
    'Pedido do grupo · leve',
    'Fora do pedido: de 2020',
    '2020 · 1h45 · Drama',
    'Nota 8,2 no IMDb · 2 mil votos',
    'Palma de Ouro',
    'na Criterion Collection',
    '92% no Rotten Tomatoes',
  ])
})

void test('direct answers run from hate to love, with a separate rewatch decision', () => {
  assert.deepEqual(
    reactionOptions('proposal').map((o) => o.label),
    [
      'Odiei · 1\u00a0estrela',
      'Não gostei · 2\u00a0estrelas',
      'Gostei · 3,5\u00a0estrelas',
      'Gostei muito · 4,5\u00a0estrelas',
    ],
  )
  assert.deepEqual(
    reactionOptions('reaction').map((o) => o.label),
    ['Odiei', 'Não gostei', 'Gostei', 'Gostei muito'],
  )
  assert.deepEqual(
    reactionOptions('rewatch').map((o) => o.label),
    ['Hoje não', 'Topo', 'Quero'],
  )
})

void test('only an early handoff asks how many options to leave', () => {
  const ask = (accepted: number) =>
    sharedVoting.passQuestion({ accepted, goal: 3 })
  assert.equal(ask(1), 'Passar a vez com só 1 opção?')
  assert.equal(ask(2), 'Passar a vez com só 2 opções?')
  assert.equal(ask(3), null)
  assert.equal(ask(4), null)
})

void test('a poll keeps a reaction only on the same active card of the same Vez', () => {
  const turn = {
    person: 'bruno',
    films: ['tt1', 'tt2'],
    at: 0,
    accepted: 0,
    handoff: false,
    canPass: false,
  }
  const pending = { turn, stage: 'rewatch' as const }
  assert.equal(currentReaction({ ...turn }, pending), pending)
  const next = { ...turn, person: 'iara' }
  assert.equal(currentReaction(next, pending), undefined)
  assert.equal(currentReaction({ ...turn, handoff: true }, pending), undefined)
  assert.equal(currentReaction({ ...next, handoff: true }, pending), undefined)
  const advanced = currentReaction({ ...turn, at: 1 }, pending)
  assert.equal(advanced, undefined)
  assert.equal(currentReaction(turn, advanced), undefined)
  assert.equal(currentReaction({ ...turn, films: ['tt2'] }, pending), undefined)
})

void test('a row says the strongest reason for the film, its own before a shared one (#2957)', () => {
  const line = (text: string, strength: 'strong' | 'moderate' | 'weak') => ({
    text,
    people: ['iara'],
    strength,
    against: false,
  })
  const seen = { ...line('já viu', 'strong'), against: true }
  const director = line('dirigido por Helena Prado', 'strong')
  const cast = line('com Rui Tavares', 'strong')
  const tag = line('tem farol', 'moderate')
  const shared = sharedLines([
    { lines: [director, cast] },
    { lines: [director, tag] },
  ])
  assert.equal(strongestLine([director, cast], shared), cast)
  assert.equal(strongestLine([director, tag], shared), director)
  assert.equal(strongestLine([seen, tag], shared), tag)
  assert.equal(strongestLine([seen], shared), seen)
  assert.equal(strongestLine([], shared), undefined)
})

const BRUNO = { slug: 'bruno', label: 'Você', owner: true }
const IARA = { slug: 'iara', label: 'Iara', owner: false }
const said = (text: string, weight: number, against = false) => ({
  text,
  weight,
  against,
  source: 'Wikidata',
  details: [],
})
const NIGHT = [
  {
    person: 'bruno',
    reasons: [said('Você deu 8 a Cais.', 0.4), said('Drama.', 0.9, true)],
  },
  { person: 'iara', reasons: [said('Deu 9 a Cais.', 0.7)] },
]

void test('a row says the reason that counts most, whose it is, and one against only alone (#3826)', () => {
  const both = [BRUNO, IARA]
  assert.deepEqual(rowReason(NIGHT, both), { text: 'Iara: deu 9 a Cais.' })
  assert.deepEqual(rowReason(NIGHT.slice(0, 1), both), {
    text: 'Você deu 8 a Cais.',
  })
  assert.deepEqual(
    rowReason(
      [{ person: 'bruno', reasons: [said('Drama.', 0.9, true)] }],
      both,
    ),
    { text: 'Drama.', against: true },
  )
  assert.equal(rowReason([], both), undefined)
})

void test('opened, each Presente has her own reasons, the ones against apart (#3826)', () => {
  const say = (source: string) => source
  assert.deepEqual(
    reasonSides(NIGHT, [BRUNO, IARA], say).map(({ title, people }) => [
      title,
      people.map(({ name, lines }) => [name, lines.map((l) => l.text)]),
    ]),
    [
      [
        'Por que cada um vai gostar',
        [
          ['Você', ['Você deu 8 a Cais.']],
          ['Iara', ['Deu 9 a Cais.']],
        ],
      ],
      ['Por que alguém pode não gostar', [['Você', ['Drama.']]]],
    ],
  )
  const [alone] = reasonSides(NIGHT, [BRUNO], say)
  assert.equal(alone?.title, 'Por que você vai gostar')
  assert.equal(alone?.people[0]?.name, undefined)
  assert.deepEqual(
    personReasons(NIGHT, IARA, say).map(({ title }) => title),
    ['Por que vai gostar'],
  )
})

void test('on the room’s screen a row says what the Catálogo knows (#2957)', () => {
  const chips = ['2020', '1h45', 'Drama', 'Mistério']
  assert.equal(
    publicReason({ chips, awards: ['Palma de Ouro'], critics: ['92%'] }),
    'Palma de Ouro',
  )
  assert.equal(publicReason({ chips, critics: ['92%'] }), '92%')
  assert.equal(publicReason({ chips }), 'Drama · Mistério')
})
