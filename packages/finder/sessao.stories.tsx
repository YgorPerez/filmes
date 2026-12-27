import { useState } from 'react'
import { SessionScreen } from './session-screen'
import type { SessionAccess } from './session-access'
import type { TellForm, Told } from './tell'
import type { BillboardChange, SessionCard, SessionView } from './session-view'
import { FILMS } from './story-films'
import { ScreenFrame } from './story-screen'
import { framed, phone, tv } from './story-rooms'
import { QR } from './story-qr'
import { MEMBERS, storySessions } from './story-sessions'

// A Sessão on the phone and the TV (#2723): the Cartaz with its cards, who
// still owes her Votos, and the Código. On the phone Ana votes Sim or Não on
// each card; the TV is the room's shared screen, with the QR for the phones
// and the Hoje é este? the Votos suggest. The variants show the match, a
// Hoje é este already confirmed, and the day after, when Contar como foi
// comes first.

export default {
  title: 'Screens/Sessao',
  decorators: [framed],
  parameters: { layout: 'fullscreen' },
}

const press = () => undefined

/** What Contar como foi sent, and the Cartaz's replies. */
const saved: Told[] = []
const marked: BillboardChange[] = []

const [farol, milagres] = FILMS

const CARDS: SessionCard[] = [
  {
    id: farol!.id,
    number: 1,
    title: farol!.title,
    year: 2012,
    poster: farol!.poster ?? undefined,
    imdbRating: 7.6,
    vote: 'yes',
  },
  {
    id: milagres!.id,
    number: 2,
    title: milagres!.title,
    year: 2019,
    poster: milagres!.poster ?? undefined,
    nomination: 'indicado por Teo',
  },
  {
    id: 'tt9000301',
    number: 3,
    title: 'Cais',
    year: 2008,
    imdbRating: 6.9,
    new: true,
  },
  {
    id: 'tt9000401',
    number: 4,
    title: 'A Última Sessão de Verão',
    year: 1997,
    outsideRequest: 'de 1997',
  },
]

const NAMES = ['Iara', 'Teo', 'Você']

const mean = (count: number, who: string, average: string, far: string) => ({
  text: `Você deu nota a ${count} filmes ${who}: média ${average}, ${far} da sua média.`,
  source: 'Wikidata',
})
const FOR = [
  mean(6, 'de Helena Prado', '8,9', '1,4 acima'),
  mean(4, 'com Marta Lume', '8,3', '0,8 acima'),
  mean(31, 'do gênero Mistério', '7,9', '0,4 acima'),
  mean(12, 'do gênero Suspense', '7,8', '0,3 acima'),
]
const AGAINST = mean(58, 'do gênero Drama', '6,6', '0,9 abaixo')
const GROUP = 'Por que cada um vai gostar'
const NOT_FOR_ALL = 'Por que alguém pode não gostar'
const AGAINST_SIDE = {
  title: NOT_FOR_ALL,
  against: true as const,
  people: [{ name: 'Você', lines: [AGAINST] }],
}

/** More than three with one against, three, only against, and none. */
const REASONED: NonNullable<SessionCard['reasons']>[] = [
  {
    row: { text: FOR[0]!.text },
    sides: [
      {
        title: GROUP,
        people: [
          {
            name: 'Iara',
            lines: [
              {
                text: 'Deu nota a 3 filmes de Helena Prado: média 9,0, 1,5 acima da própria média.',
                source: 'Wikidata',
              },
            ],
          },
          { name: 'Você', lines: FOR },
        ],
      },
      AGAINST_SIDE,
    ],
    notes: ['Teo já viu'],
  },
  {
    row: { text: FOR[0]!.text },
    sides: [
      { title: GROUP, people: [{ name: 'Você', lines: FOR.slice(0, 3) }] },
    ],
    notes: ['Iara e Teo: sem fato sobre este filme'],
  },
  {
    row: { text: AGAINST.text, against: true },
    sides: [AGAINST_SIDE],
    notes: ['Iara e Teo: sem fato sobre este filme'],
  },
  { sides: [], notes: ['Iara, Teo e Você: sem fato sobre este filme'] },
]

/** A list as long as a night of three gets (#2957): twelve films, each
 * with everyone's reasons, as Ana's own phone has them. */
const LONG: SessionCard[] = [
  ...FILMS.map(({ id, title, poster }) => ({ id, title, poster })),
  {
    id: 'tt9000501',
    title: 'O Homem que Consertava Rádios de Ouvido',
    poster: undefined,
  },
  { id: 'tt9000502', title: 'Terra de Ninguém', poster: undefined },
  { id: 'tt9000503', title: 'Maré Baixa', poster: undefined },
  { id: 'tt9000504', title: 'Sala 3', poster: undefined },
  { id: 'tt9000505', title: 'O Inventário do Meu Pai', poster: undefined },
  { id: 'tt9000506', title: 'Praia de Dentro', poster: undefined },
  { id: 'tt9000507', title: 'Vento Leste', poster: undefined },
  { id: 'tt9000508', title: 'A Costureira e o Mar', poster: undefined },
  { id: 'tt9000509', title: 'Doze Estações', poster: undefined },
  { id: 'tt9000510', title: 'Quintal', poster: undefined },
]
  .slice(0, 12)
  .map(({ id, title, poster }, index) => ({
    id,
    title,
    number: index + 1,
    poster: poster ?? undefined,
    year: 1997 + index * 2,
    runtimeMinutes: 92 + index * 3,
    imdbRating: 6.4 + (index % 5) / 4,
    ...(index % 3 !== 2 && {
      predicted: { value: 7 + (index % 3), confidence: 0.7 },
    }),
    ...(index === 2 && { new: true as const }),
    reason: {
      text: 'dirigido por Helena Prado, de quem gosta',
      who: [NAMES[index % 3]!],
      strength: index % 2 ? 'moderate' : 'strong',
    },
    why: {
      lines: [
        {
          text: 'dirigido por Helena Prado, de quem gosta',
          who: [NAMES[index % 3]!],
          strength: index % 2 ? 'moderate' : 'strong',
          source: 'MovieLens',
        },
        {
          text: 'já viu e deu 2 estrelas',
          who: [NAMES[(index + 1) % 3]!],
          strength: 'weak',
          source: 'Letterboxd de Teo',
          against: true,
        },
      ],
      withoutFact: [NAMES[(index + 2) % 3]!],
    },
    groupTitle: {
      reasons: ['Passou pelas restrições da Sessão.', 'Drama · Mistério'],
      synopsis: 'Um faroleiro recebe cartas de um navio que nunca chega.',
      about: { imdbUrl: 'https://www.imdb.com/title/' + id + '/' },
    },
  }))

const EDITOR: SessionView['editor'] = {
  person: 'ana',
  version: 1,
  choices: ['leve', 'tenso'],
  moods: ['leve'],
  removed: [
    { id: 'tt9000601', title: 'O Longo Inverno', limit: 'Até 1h50' },
    { id: 'tt9000602', title: 'Sete Horas', limit: 'Até 1h50' },
    { id: 'tt9000603', title: 'Rua Doze', limit: 'Já vistos' },
  ],
}

const ROOM_REASONS = [
  '92% no Rotten Tomatoes',
  'é comédia, o Clima que vocês pediram',
  'nenhum de vocês viu, e cabe até 1h50',
  'baseado no livro mais vendido do ano em que saiu, com roteiro da própria autora',
  'entre os 250 de maior nota',
]

/** The same night on a server that has each one's numbers (#3826). */
const NUMBERED: SessionCard[] = LONG.map((card, index) => {
  const reasons = REASONED[index % REASONED.length]!
  return {
    ...card,
    reasons,
    ...(!reasons.row && {
      reason: undefined,
      why: { lines: [], withoutFact: NAMES },
    }),
  }
})

/** On the TV nobody's taste shows: the row says what the Catálogo knows. */
const ROOM: SessionCard[] = LONG.map((card, index) => ({
  ...card,
  why: undefined,
  predicted: undefined,
  reason: { text: ROOM_REASONS[index % ROOM_REASONS.length]! },
}))

const invite = {
  url: 'https://finder.temestudo.cloud/participar?sessao=s-1222&chave=fixture',
  code: 'K7M2QP',
  qr: QR,
}

const OPEN: SessionView = {
  id: 's-1222',
  date: '2026-12-22T21:00:00Z',
  open: true,
  members: MEMBERS,
  request: 'Iara, Teo e Ana · até 1h50 · leve',
  cards: CARDS,
  invite,
  revision: 'r1',
}

const VOTING: SessionView = { ...OPEN, canVote: true }

const SUGGESTED: SessionView = {
  ...OPEN,
  canConfirm: true,
  tonight: {
    film: farol!.id,
    title: farol!.title,
    poster: farol!.poster ?? undefined,
  },
}

const MATCHED: SessionView = {
  ...OPEN,
  members: MEMBERS.map((m) => ({ ...m, voted: true })),
  invite: undefined,
  allYes: [farol!.id],
  tonight: {
    film: farol!.id,
    title: farol!.title,
    confirmed: true,
    match: true,
  },
}

const CONFIRMED: SessionView = {
  ...MATCHED,
  tonight: { film: milagres!.id, title: milagres!.title, confirmed: true },
}

/** The day after a night nobody said the film of. */
const UNKNOWN: SessionView = { ...OPEN, invite: undefined }

/** The day after: the film was seen, and telling how it went comes first. */
const NEXT_DAY = '2026-12-23'

function Sessao({
  television,
  view,
  today = '2026-12-22',
  told,
}: {
  television: boolean
  view: SessionView
  /** What Contar como foi opens with. */
  told?: Partial<TellForm>
  today?: string
}) {
  // One access per story: a new one each render would read the Sessão
  // again from the start.
  const [access] = useState((): SessionAccess => {
    const kept = storySessions({ view })
    return {
      ...kept,
      form: async (id) => ({ ...(await kept.form(id)), ...told }),
      tell: async (_id, sent) => void saved.push(sent),
      edit: async (change) => void ('marks' in change && marked.push(change)),
    }
  })
  return (
    <ScreenFrame television={television} tab="sessions">
      <SessionScreen
        practiced
        finishPractice={press}
        id={view.id}
        tv={television}
        access={access}
        back={press}
        backLabel="Sessões"
        posterWidth={television ? 180 : 150}
        open={press}
        today={today}
        stage={press}
        report={press}
      />
    </ScreenFrame>
  )
}

export const Phone = {
  ...phone,
  render: () => <Sessao television={false} view={VOTING} />,
}

export const TV = {
  ...tv,
  render: () => <Sessao television view={SUGGESTED} />,
}

export const PhoneMatch = {
  ...phone,
  render: () => <Sessao television={false} view={MATCHED} />,
}

export const TVTonight = {
  ...tv,
  render: () => <Sessao television view={CONFIRMED} />,
}

export const PhoneDayAfter = {
  ...phone,
  render: () => <Sessao television={false} view={MATCHED} today={NEXT_DAY} />,
}

export const TVDayAfter = {
  ...tv,
  render: () => <Sessao television view={CONFIRMED} today={NEXT_DAY} />,
}

type Play = { userEvent: { click: (element: Element) => Promise<void> } }

/** A button by its name, once it is on the page; a Modal's is outside the
 * story. */
async function button(name: string) {
  for (let i = 0; i < 50; i++) {
    const found = [...document.querySelectorAll('[role=button], button')].find(
      (node) => (node.getAttribute('aria-label') ?? node.textContent) === name,
    )
    if (found) return found
    await new Promise(requestAnimationFrame)
  }
  throw new Error('No button ' + name)
}

function check(holds: boolean, what: string) {
  if (!holds) throw new Error(what)
}

const isSelected = (node: Element) =>
  node.getAttribute('aria-selected') === 'true'

/** Any night: the posters, one of them tapped, then the stars (#2958). */
const picks = async ({ userEvent }: Play) => {
  saved.length = 0
  await userEvent.click(await button('Contar como foi'))
  await userEvent.click(await button('Milagres de Domingo'))
  await userEvent.click(await button('4,5 de 5 estrelas'))
  check(isSelected(await button('4,5 de 5 estrelas')), 'No Nota was taken')
}

/** Four taps from the Sessão to the Nota recorded. */
const tells = async (play: Play) => {
  await picks(play)
  await play.userEvent.click(await button('Gravar e fechar a Sessão'))
  await button('Contar como foi')
  const [sent] = saved
  check(sent?.film === milagres!.id, 'Not the film tapped: ' + sent?.film)
  check(
    JSON.stringify(sent?.answers) ===
      JSON.stringify([{ person: 'iara', rating: 9 }]),
    'Not her Nota: ' + JSON.stringify(sent?.answers),
  )
}

const ONE = { people: [{ person: 'iara', name: 'Iara' }] }

export const PhoneTold = {
  ...phone,
  render: () => (
    <Sessao television={false} view={UNKNOWN} today={NEXT_DAY} told={ONE} />
  ),
  play: tells,
}

export const PhonePosters = {
  ...phone,
  render: () => <Sessao television={false} view={UNKNOWN} today={NEXT_DAY} />,
  play: async ({ userEvent }: Play) => {
    await userEvent.click(await button('Contar como foi'))
    await button('Cais')
  },
}

export const TVPosters = {
  ...tv,
  render: () => <Sessao television view={UNKNOWN} today={NEXT_DAY} />,
  play: PhonePosters.play,
}

const YOURS: Partial<TellForm> = {
  people: [
    { person: 'ana', name: 'Ana', you: true },
    { person: 'iara', name: 'Iara' },
    { person: 'teo', name: 'Teo' },
  ],
  links: [
    { person: 'iara', name: 'Iara', url: invite.url },
    { person: 'teo', name: 'Teo', url: invite.url },
  ],
}

export const PhoneTelling = {
  ...phone,
  render: () => (
    <Sessao television={false} view={UNKNOWN} today={NEXT_DAY} told={YOURS} />
  ),
  play: picks,
}

export const TVTelling = {
  ...tv,
  render: () => <Sessao television view={UNKNOWN} today={NEXT_DAY} />,
  play: picks,
}

const KEPT: Partial<TellForm> = {
  told: true,
  film: { id: farol!.id, title: farol!.title, poster: farol!.poster! },
  people: [
    { person: 'iara', name: 'Iara', rating: 7 },
    { person: 'teo', name: 'Teo', level: 'liked' },
  ],
}

/** The correction opens with what was told, and sends it back as it was. */
export const PhoneCorrection = {
  ...phone,
  render: () => (
    <Sessao
      television={false}
      view={{ ...MATCHED, open: false }}
      today={NEXT_DAY}
      told={KEPT}
    />
  ),
  play: async ({ userEvent }: Play) => {
    saved.length = 0
    await userEvent.click(await button('Corrigir o que contei'))
    check(isSelected(await button('3,5 de 5 estrelas')), 'A 7 is not 3,5 stars')
    // Its state is Android's: react-native-web writes none. What is sent says it.
    await button('Gostou')
    await userEvent.click(await button('Gravar a correção'))
    await button('Corrigir o que contei')
    check(
      JSON.stringify(saved[0]) ===
        JSON.stringify({
          film: farol!.id,
          answers: [
            { person: 'iara', rating: 7 },
            { person: 'teo', level: 'liked' },
          ],
          correct: true,
        }),
      'It changed: ' + JSON.stringify(saved[0]),
    )
    await userEvent.click(await button('Corrigir o que contei'))
    await button('3,5 de 5 estrelas')
  },
}

/** The page's words, once `text` is among them. */
async function says(text: string) {
  for (let i = 0; i < 50; i++) {
    if (document.body.textContent.includes(text)) return
    await new Promise(requestAnimationFrame)
  }
  throw new Error('The page does not say: ' + text)
}

/** The button whose name starts with `start`: a film's row says it all. */
async function row(start: string) {
  for (let i = 0; i < 50; i++) {
    const found = [...document.querySelectorAll('[role=button]')].find((node) =>
      node.getAttribute('aria-label')?.startsWith(start),
    )
    if (found) return found
    await new Promise(requestAnimationFrame)
  }
  throw new Error('No row ' + start)
}

const LISTED: SessionView = { ...OPEN, cards: NUMBERED, editor: EDITOR }

/** Twelve films, and at the end what the limits took out. */
export const PhoneLong = {
  ...phone,
  render: () => <Sessao television={false} view={LISTED} />,
}

export const TVLong = {
  ...tv,
  render: () => (
    <Sessao television view={{ ...OPEN, cards: ROOM, editor: EDITOR }} />
  ),
}

/** The film `at` of the list, open, with no Força anywhere. */
const opens =
  (at: number, ...words: string[]) =>
  async ({ userEvent }: Play) => {
    await userEvent.click(await row(`${at}. `))
    for (const text of words) await says(text)
    check(
      !document.querySelector('[aria-label^="Força"]') &&
        !document.body.textContent.includes('Força'),
      'The Força is still there',
    )
  }

/** One tap opens each one's reasons: three, the rest under their button, and
 * apart the ones against the film (#3826). */
export const PhoneReasons = {
  ...phone,
  render: () => <Sessao television={false} view={LISTED} />,
  play: async (play: Play) => {
    await opens(1, GROUP, NOT_FOR_ALL, 'Teo já viu', 'Trocar')(play)
    const last = '12 filmes do gênero Suspense'
    check(!document.body.textContent.includes(last), 'It shows all four')
    await play.userEvent.click(await button('Você: Mais 1 motivo'))
    await says(last)
  },
}

/** The TV of a Presente signed in on it. */
export const TVReasons = {
  ...tv,
  render: () => <Sessao television view={LISTED} />,
  play: opens(1, GROUP, NOT_FOR_ALL),
}

export const PhoneThreeReasons = {
  ...phone,
  render: () => <Sessao television={false} view={LISTED} />,
  play: opens(2, GROUP, '31 filmes do gênero Mistério'),
}

export const PhoneOnlyAgainst = {
  ...phone,
  render: () => <Sessao television={false} view={LISTED} />,
  play: opens(3, NOT_FOR_ALL, '0,9 abaixo da sua média'),
}

export const PhoneNoReasons = {
  ...phone,
  render: () => <Sessao television={false} view={LISTED} />,
  play: opens(4, 'Iara, Teo e Você: sem fato sobre este filme'),
}

/** A Sessão saved before the numbers says what it recorded. */
export const PhoneSavedBefore = {
  ...phone,
  render: () => (
    <Sessao
      television={false}
      view={{ ...OPEN, cards: LONG, editor: EDITOR }}
    />
  ),
  play: opens(
    1,
    GROUP,
    'dirigido por Helena Prado, de quem gosta',
    'MovieLens',
    'Você: sem fato sobre este filme',
  ),
}

/** Every row with its reason and, while she votes, its Sim and Não. */
export const PhoneVoting = {
  ...phone,
  render: () => (
    <Sessao television={false} view={{ ...LISTED, canVote: true }} />
  ),
}

/** The room's screen opens the public facts, never a person's reasons. */
export const TVFilm = {
  ...tv,
  render: () => (
    <Sessao television view={{ ...OPEN, cards: ROOM, editor: EDITOR }} />
  ),
  play: async ({ userEvent }: Play) => {
    await userEvent.click(await row('1. '))
    await says('Por que para nós')
    check(
      !document.body.textContent.includes('Por que cada um'),
      'The TV said a person’s reasons',
    )
  },
}

/** What the limits took out opens by limit, and one comes back. */
export const PhoneRemoved = {
  ...phone,
  render: () => <Sessao television={false} view={LISTED} />,
  play: async ({ userEvent }: Play) => {
    marked.length = 0
    await userEvent.click(await button('3 tirados pelos limites'))
    await says('Já vistos')
    const box = [...document.querySelectorAll('[role=checkbox]')].find((node) =>
      node.textContent.includes('Sete Horas'),
    )
    await userEvent.click(box!)
    await userEvent.click(await button('Enviar alterações'))
    await says('Alterações salvas.')
    check(marked[0]?.bringBack?.join() === 'tt9000602', 'It did not come back')
  },
}

/** The Cartaz's Já vi: each one's Nota in stars, and the same half again
 * takes it off. The row says what is not sent yet. */
export const PhoneMarks = {
  ...phone,
  render: () => (
    <Sessao
      television={false}
      view={{ ...OPEN, cards: CARDS.slice(0, 1), editor: EDITOR }}
    />
  ),
  play: async ({ userEvent }: Play) => {
    marked.length = 0
    await userEvent.click(await row('1. '))
    await userEvent.click(await button('Iara'))
    const half = await button('4 de 5 estrelas')
    await userEvent.click(half)
    check(isSelected(half), 'No Nota was taken')
    await button('Iara · 4 de 5 estrelas')
    await userEvent.click(half)
    check(!isSelected(half), 'The Nota stayed')
    await userEvent.click(half)
    await userEvent.click(await button('Voltar ao Cartaz'))
    await says('Já vi · falta enviar')
    await userEvent.click(await button('Enviar alterações'))
    await says('Alterações salvas.')
    check(
      marked[0]?.marks[farol!.id]?.ratings['iara'] === 8,
      'Her Já vi was not sent',
    )
  },
}

/** Chamar's Código is nowhere on the page until it is asked for (#3039). */
const asksCode = async ({ userEvent }: Play) => {
  check(!document.body.innerHTML.includes(invite.code), 'The code was shown')
  await userEvent.click(await button('Não consigo ler o QR'))
  check(document.body.innerHTML.includes(invite.code), 'The code never came')
}

export const PhoneCode = { ...Phone, play: asksCode }
export const TVCode = { ...TV, play: asksCode }
