import { titleWord } from '@filmes/engine/title-word'
import {
  REASONS,
  reasonSections,
  type ReasonLine,
  type ReasonSection,
  type TitleAbout,
} from './title-page.ts'
import type { WatchOffers } from './watch-offers.ts'
import type { TitleCard } from './title-card.ts'
import { starsAmount } from './stars.ts'

// The Sessão's view model (#2156, map #2146, ADR 0017): what the web's
// Cartaz, the phone and the TV show of one Sessão. The server builds it
// once (frontend/src/platform/session-view.ts) and every host reads the
// same fields; what a field says in words lives here, so the three say it
// the same. A Casa's device (the TV, a phone without a personal sign-in)
// never gets Evidence: no Motivo, no Nota prevista of a Presente.

/** A Presente, in the Sessão's order. */
export type SessionMember = {
  person: string
  name: string
  /** The shortest start of her name no other Presente's starts with. */
  initial: string
  /** 1 to the palette's size, as her avatar's. */
  color: number
  /** She sent her Votos. */
  voted: boolean
}

/** One card in voting order, including extras and ranked results. */
export type SharedVotingCard = TitleCard & {
  /** Its number on the list, from 1 (not `position`, which a card's
   * playback already names). */
  number: number
  /** Only in an authorized shared turn or its result. */
  namedVotes?: NamedVotes
}

/** Public catalog signals only. A Presente's lines can name a private
 * rating, a report or a source even when several people share a reason. */
type GroupFacts = {
  readonly id: string
  readonly chips: readonly string[]
  readonly show?: string
  readonly anime?: boolean
  readonly imdbRatingText: string | null
  readonly votesText: string
  readonly awards?: readonly string[]
  readonly curatedLists?: readonly string[]
  readonly critics?: readonly string[]
  readonly outsideRequest?: string
}

export const groupWhy = 'Por que para nós'
export function groupReasons(
  film: GroupFacts,
  session: {
    readonly request: {
      readonly parts: readonly string[]
      readonly floor?: string
    }
    readonly tonight?: { readonly allYes?: readonly string[] } | null
  },
) {
  const parts = session.request.parts.filter((p) => p !== session.request.floor)
  const rating = film.imdbRatingText
  return [
    ...(session.tonight?.allYes?.includes(film.id)
      ? ['Todos toparam este título.']
      : []),
    ...(parts.length ? ['Pedido do grupo · ' + parts.join(' · ')] : []),
    film.outsideRequest
      ? 'Fora do pedido: ' + film.outsideRequest
      : 'Passou pelas restrições da Sessão.',
    // A Série's own line says what it is, an anime's too.
    [film.anime && !film.show && titleWord(film), ...film.chips, film.show]
      .filter(Boolean)
      .join(' · '),
    ...(rating
      ? ['Nota ' + rating + ' no IMDb · ' + film.votesText + ' votos']
      : []),
    ...(film.awards ?? []),
    ...(film.curatedLists ?? []),
    ...(film.critics ?? []),
  ].filter(Boolean)
}

/** A room can inspect the title without opening anyone's personal page. */
export type GroupTitle = {
  reasons: string[]
  synopsis?: string
  about: Omit<TitleAbout, 'related'>
  watch?: WatchOffers
}

export type Strength = 'strong' | 'moderate' | 'weak'

/** One Evidência, in the engine's words, with its Força, its Fonte and the
 * Presentes it is about by name ("Você" for who looks). */
export type SessionReason = {
  text: string
  who: string[]
  strength: Strength
  source?: string
  /** It weighs against the film, as a Já visto does. */
  against?: true
}

/** The one reason of a film's row (#2957): an Evidência with its Força, or
 * the Catálogo's facts on a Casa's device. */
export type RowReason = Pick<SessionReason, 'text'> &
  Partial<Pick<SessionReason, 'who' | 'strength' | 'against'>>

type Weighed = {
  readonly text: string
  readonly people?: readonly string[]
  readonly strength: Strength
  readonly against: boolean
}

const lineKey = (line: Weighed) =>
  `${line.people?.join(' ')}:${line.strength}:${line.against}:${line.text}`

/** The lines every film of a list of two or more has (#272): between two
 * reasons as strong, a row says the one that is its own. */
export function sharedLines(
  films: readonly { readonly lines: readonly Weighed[] }[],
): ReadonlySet<string> {
  const [first, ...rest] = films.map(({ lines }) => new Set(lines.map(lineKey)))
  if (!first || rest.length === 0) return new Set()
  return new Set([...first].filter((key) => rest.every((l) => l.has(key))))
}

const STRENGTH_ORDER = { strong: 0, moderate: 1, weak: 2 } as const

/** The one reason of a row (#2957): the strongest for the film, a line
 * against it only when there is no other. */
export function strongestLine<Line extends Weighed>(
  lines: readonly Line[],
  shared: ReadonlySet<string>,
): Line | undefined {
  const rank = (line: Line) =>
    (line.against ? 10 : 0) +
    STRENGTH_ORDER[line.strength] * 2 +
    (shared.has(lineKey(line)) ? 1 : 0)
  return [...lines].sort((a, b) => rank(a) - rank(b))[0]
}

/** What a row says on a Casa's device, where nobody's taste shows: what the
 * critics said, else its genres. A Sessão saved before the prizes and the
 * lists left the choice (#3823, #4017) says those first, as it recorded. */
export const publicReason = ({
  awards,
  curatedLists,
  critics,
  chips,
}: Pick<GroupFacts, 'awards' | 'curatedLists' | 'critics' | 'chips'>) =>
  awards?.[0] ??
  curatedLists?.[0] ??
  critics?.[0] ??
  chips.filter((chip) => !/^\d/u.test(chip)).join(' · ')

/** A film of the current list, on the screen's number. */
/** A Presente's reasons as the Cartaz has them (#3826): each a whole
 * sentence, to her when she looks. */
type PersonReasons = {
  readonly person: string
  readonly reasons: readonly {
    readonly text: string
    readonly against: boolean
    readonly weight: number
    readonly source: string | null
    readonly details: readonly {
      readonly text: string
      readonly source: string | null
    }[]
  }[]
}

type ReasonPerson = {
  readonly slug: string
  /** "Você" for who looks, else her name. */
  readonly label: string
  readonly owner: boolean
}

/** The one reason of a row and, opened, each Presente's on each side. */
export type SessionReasons = {
  row?: { text: string; against?: true }
  sides: ReasonSide[]
  /** Who saw it and who has no Fato about it. */
  notes: string[]
}

export type ReasonSide = {
  title: string
  against?: true
  /** No name when only one Presente is there. */
  people: { name?: string; lines: readonly ReasonLine[] }[]
}

type SaySource = (source: string) => string

const reasonLines = (
  { reasons }: PersonReasons,
  against: boolean,
  say: SaySource,
): ReasonLine[] =>
  reasons
    .filter((reason) => reason.against === against)
    .map(({ text, source, details }) => ({
      text,
      ...(source && { source: say(source) }),
      ...(details.length > 0 && {
        details: details.map((detail) => ({
          text: detail.text,
          ...(detail.source && { source: say(detail.source) }),
        })),
      }),
    }))

/** The row's reason: the one that counts most for the film among the
 * Presentes, one against it only when there is no other. */
export function rowReason(
  all: readonly PersonReasons[],
  people: readonly ReasonPerson[],
): SessionReasons['row'] {
  const [first] = all
    .flatMap(({ person, reasons }) =>
      reasons.map((reason) => ({ person, reason })),
    )
    .sort(
      (a, b) =>
        Number(a.reason.against) - Number(b.reason.against) ||
        b.reason.weight - a.reason.weight,
    )
  if (!first) return undefined
  const { text, against } = first.reason
  const who = people.find(({ slug }) => slug === first.person)
  return {
    text:
      who && !who.owner && people.length > 1
        ? `${who.label}: ${text.charAt(0).toLowerCase()}${text.slice(1)}`
        : text,
    ...(against && { against: true as const }),
  }
}

const SIDE_TITLES = {
  alone: { for: REASONS.for.title, against: REASONS.against.title },
  group: {
    for: 'Por que cada um vai gostar',
    against: 'Por que alguém pode não gostar',
  },
  /** The Sessão was told: nobody is about to see it. */
  closed: { for: 'Por que estava na lista', against: 'O que pesava contra' },
} as const

/** Each Presente's reasons, the ones for the film and then the ones against
 * it, in the Presentes' order. */
export function reasonSides(
  all: readonly PersonReasons[],
  people: readonly ReasonPerson[],
  say: SaySource,
  open = true,
): ReasonSide[] {
  const alone = people.length === 1
  const titles = SIDE_TITLES[open ? (alone ? 'alone' : 'group') : 'closed']
  return [false, true].flatMap((against) => {
    const theirs = people.flatMap(({ slug, label }) => {
      const hers = all.find(({ person }) => person === slug)
      const lines = hers ? reasonLines(hers, against, say) : []
      return lines.length > 0 ? [{ ...(!alone && { name: label }), lines }] : []
    })
    return theirs.length > 0
      ? [
          {
            title: titles[against ? 'against' : 'for'],
            ...(against && { against: true as const }),
            people: theirs,
          },
        ]
      : []
  })
}

/** One Presente's reasons alone, under her own tab. */
export function personReasons(
  all: readonly PersonReasons[],
  person: ReasonPerson,
  say: SaySource,
): readonly ReasonSection[] {
  const hers = all.find((theirs) => theirs.person === person.slug)
  if (!hers) return []
  const sections = reasonSections(
    [false, true].flatMap((against) =>
      reasonLines(hers, against, say).map((line) => ({ ...line, against })),
    ),
    false,
  )
  return person.owner
    ? sections
    : sections.map(({ title, lines }) => ({
        title:
          title === REASONS.for.title
            ? 'Por que vai gostar'
            : 'Por que pode não gostar',
        lines,
      }))
}

export type SessionCard = SharedVotingCard & {
  /** The reasons with their numbers (#3826), only on a Presente's own phone
   * (ADR 0017). Without them, a Casa's device, an older server or a Sessão
   * from before them, the card shows `reason` and `why`. */
  reasons?: SessionReasons
  /** The row's one reason (#2957). */
  reason?: RowReason
  /** Each Presente's reasons, only on a Presente's own phone (ADR 0017), and
   * who has no Fato about the film. */
  why?: { lines: SessionReason[]; withoutFact: string[] }
  groupTitle?: GroupTitle
  /** Came in with this version. */
  new?: true
  /** "Fora do pedido: de 1951" (#1229): the Afrouxar let it in. */
  outsideRequest?: string
  /** "indicado por Teo" (#506). */
  nomination?: string
  /** The standing Voto on it of who votes on this screen (#2172): her
   * Conta on a signed-in phone, the chosen profile on the TV. */
  vote?: SessionVote
}

/** A Voto (#182): one no takes the film out. */
export type SessionVote = 'yes' | 'no'
export type SharedVote =
  | SessionVote
  | 'want'
  | 'willing'
  | 'love'
  | 'love-want'
  | 'love-willing'
  | 'hate'
  | 'like'
  | 'dislike'
  | 'never'
export type NamedVotes = { want: string[]; willing: string[] }
export const voteLines = (votes?: NamedVotes) =>
  votes
    ? [
        ...(votes.want.length ? ['Quero: ' + joinNames(votes.want)] : []),
        ...(votes.willing.length ? ['Topo: ' + joinNames(votes.willing)] : []),
      ]
    : []

/** Hoje é este (#398): the confirmed film, or the suggestion while the
 * Votos are open. */
export type SessionTonight = {
  film: string
  title: string
  poster?: string
  /** A Dono confirmed it, or the match did: the Votos closed. */
  confirmed?: true
  /** The Votos' match confirmed it (#1511). */
  match?: true
}

/** How someone who is not there joins (Chamar, #1533): the Link da Sessão,
 * which a phone reads from the QR, and its Código. */
export type SessionInvite = { url: string; code: string }

export type SharedAction =
  | 'retry'
  | 'start'
  | 'answer'
  | 'begin'
  | 'undo'
  | 'pass'
export const isSharedAction = (action: unknown): action is SharedAction =>
  action === 'retry' ||
  action === 'start' ||
  action === 'answer' ||
  action === 'begin' ||
  action === 'undo' ||
  action === 'pass'
export type SharedPlan = { size: number; goal: number }
export type SharedTurn = {
  keepRating?: true
  retry?: string[]
  goal?: number
  choosing?: true
  person: string
  films: string[]
  at: number
  accepted: number
  handoff: boolean
  canPass: boolean
}
export type PendingReaction = {
  turn: SharedTurn
  stage: 'reaction' | 'rewatch'
}

export function currentReaction(turn?: SharedTurn, pending?: PendingReaction) {
  if (!pending || !turn || turn.handoff || turn.choosing) return
  const previous = pending.turn
  if (
    turn.person === previous.person &&
    turn.at === previous.at &&
    turn.films[turn.at] === previous.films[previous.at]
  )
    return pending
}

export type SessionView = {
  sharedPlan?: SharedPlan
  sharedCard?: SessionCard
  matches?: SessionCard[]
  shared?: SharedTurn
  id: string
  /** The day it was opened, ISO. */
  date: string
  /** `show` for a Sessão of Séries de TV. */
  kind?: 'show'
  /** Only the Anime of its kind (#3190). */
  anime?: true
  /** No Feedback yet. */
  open: boolean
  /** Only Como foi told it, a Presente at a time: Contar como foi is still
   * to come. */
  partial?: true
  members: SessionMember[]
  /** The request as the Cartaz's label says it: "Iara e Teo · até 1h40 ·
   * leve". */
  request: string
  /** The Falta (#357), with the list short. */
  shortfall?: string
  cards: SessionCard[]
  tonight?: SessionTonight
  /** Todos toparam (#647): the films every Presente said yes to. */
  allYes?: string[]
  /** While the Votos are open. */
  invite?: SessionInvite
  /** Whoever looks may confirm Hoje é este here: a Dono among the
   * Presentes, or the TV in the Sessão it opened (ADR 0014). */
  canConfirm?: true
  editor?: {
    person: string
    version: number
    moods: readonly string[]
    choices: readonly string[]
    presets?: readonly string[]
    /** What the limits took out, each with the limit in words. */
    removed?: { id: string; title: string; limit: string }[]
  }
  /** Who votes on this screen is a Presente and the Votos are open
   * (#2172): each card takes her Sim or Não. */
  canVote?: true
  /** All Presentes can take turns on this device. */
  canShareVoting?: true
  /** Changes whenever anything above does: a device asks again with it and
   * gets `{same: true}` while nothing changed. */
  revision: string
}

/** Who still owes her Votos: the Pessoa who looks (`you`) and the others
 * by name. */
export type Missing = {
  readonly you: boolean
  readonly others: readonly string[]
}

/** "a", "a e b", "a, b e c". */
export const joinNames = (items: readonly string[]) =>
  items.length <= 1
    ? items.join('')
    : `${items.slice(0, -1).join(', ')} e ${items.at(-1)}`

/** Who of `members` has not voted, as `viewer` (a slug, or null for the
 * Casa) reads it. */
export const missingOf = (
  members: readonly Pick<SessionMember, 'person' | 'name' | 'voted'>[],
  viewer: string | null,
): Missing => {
  const missing = members.filter((m) => !m.voted)
  return {
    you: missing.some((m) => m.person === viewer),
    others: missing.filter((m) => m.person !== viewer).map((m) => m.name),
  }
}

/** "Falta o seu Voto e os de Iara e Teo.", "Falta o Voto de Iara.",
 * "Faltam os Votos de Iara e Teo." (#966); empty when nobody owes one. */
export const missingVotes = ({ you, others }: Missing) => {
  if (you)
    return others.length === 0
      ? 'Falta o seu Voto.'
      : `Falta o seu Voto e ${others.length === 1 ? 'o' : 'os'} de ${joinNames(others)}.`
  if (others.length === 0) return ''
  return others.length === 1
    ? `Falta o Voto de ${joinNames(others)}.`
    : `Faltam os Votos de ${joinNames(others)}.`
}

/** The caption over tonight's film: "Deu match", "Hoje é este", or the
 * suggestion's "Hoje é este?". */
export const tonightCaption = (tonight: SessionTonight) =>
  tonight.match
    ? 'Deu match'
    : tonight.confirmed
      ? 'Hoje é este'
      : 'Hoje é este?'

/** What the device says about the code of Chamar, over it, once whoever
 * cannot read the QR asks for it (#3039). */
export const inviteWords = (invite: SessionInvite) =>
  `Abra ${new URL(invite.url).host}/participar e digite este código:`

/** Whether the film's night is over, so telling how it went comes before
 * opening the film: the Sessão was told, or is from a day before `today`
 * (both ISO). */
export const tellFirst = (
  { open, date }: Pick<SessionView, 'open' | 'date'>,
  today: string,
) => !open || date.slice(0, 10) < today.slice(0, 10)

/** What a card of the list says besides the film: who nominated it, and
 * what it broke of the request. */
export const cardNotes = ({
  nomination,
  outsideRequest,
}: Pick<SessionCard, 'nomination' | 'outsideRequest'>) => [
  ...(nomination ? [nomination] : []),
  ...(outsideRequest ? ['Fora do pedido: ' + outsideRequest] : []),
]

/** "Iara e Teo: sem fato sobre este filme". */
export const withoutFactLine = (
  names: readonly string[],
  of: Pick<SessionView, 'kind' | 'anime'> = {},
) => `${joinNames(names)}: sem fato sobre ${thisTitle(of)}`

/** A title of the Sessão: "este filme", "esta série", "este anime". */
export const thisTitle = ({
  kind,
  anime,
}: Pick<SessionView, 'kind' | 'anime'>) =>
  anime ? 'este anime' : kind === 'show' ? 'esta série' : 'este filme'

/** The line after the list that opens what was taken out (#2957). */
export const removedLine = (count: number) =>
  count === 1 ? '1 tirado pelos limites' : `${count} tirados pelos limites`

/** How often a device asks again while the Sessão is on screen, in ms: the
 * TV is the shared screen and follows closer. */
export const followEvery = (television: boolean) => (television ? 3_000 : 5_000)

/** Whether the device keeps asking: only while the Votos may still move. */
export const keepsFollowing = (view: SessionView) =>
  view.open && !view.tonight?.confirmed

/** Only a Presente can start. The rest keep the Sessão's order. */
export function starterFirst<T extends { person: string }>(
  members: readonly T[],
  starter: string,
) {
  const first = members.find((m) => m.person === starter)
  return first
    ? [first, ...members.filter((m) => m.person !== starter)]
    : [...members]
}

export const sharedVoting = {
  /** Where she is in the list. */
  of: (n: number, total: number) => `Título ${n} de ${total}`,
  /** Treinar, over an example. */
  practice: {
    title: 'Treino',
    card: 'Título de exemplo',
    of: (n: number, total: number) => `Dica ${n} de ${total}`,
    skip: 'Pular',
  },
  /** The device goes to the next one, who says it is them. */
  handOff: (name: string, tv = false) =>
    `Passe o ${tv ? 'controle' : 'celular'} para ${name}`,
  begin: (name: string) => `Sou ${name}, começar`,
  resume: 'Retomar votação',
  failure:
    'Não deu para atualizar a votação. Confira onde parou antes de votar de novo.',
  refresh: 'Atualizar votação',
  results: 'Todos toparam',
  choose: 'Hoje é este',
  discuss: 'Escolham juntos qual título ver hoje.',
  title: 'Quem começa?',
  plan: ({ size, goal }: SharedPlan) =>
    size === 0
      ? 'Nenhum título atende ao pedido para a votação.'
      : size < goal
        ? `${size === 1 ? '1 título' : size + ' títulos'} · aceite se quiser`
        : `${size} títulos · meta de ${goal} aceites`,
  passQuestion: ({ accepted, goal }: Pick<SharedTurn, 'accepted' | 'goal'>) =>
    goal && accepted < goal
      ? `Passar a vez com só ${accepted} ${accepted === 1 ? 'opção' : 'opções'}?`
      : null,
  continueVoting: 'Continuar votando',
  passAnyway: 'Passar mesmo assim',
  pass: 'Passar a vez',
  lost: 'Nenhum título em comum',
  pause: (
    turn: SharedTurn,
    members: readonly { person: string; name: string }[],
  ) => {
    const starters = members.filter((m) => turn.retry?.includes(m.person))
    const lead = !starters.length
      ? 'Não há mais títulos que atendam ao pedido. Voltem ao Cartaz para mudar o pedido.'
      : starters.length < members.length
        ? 'Nenhum título teve o sim de todos. Quem ficou sem votar pode começar a próxima rodada.'
        : 'Nenhum título teve o sim de todos. Escolham quem começa se quiserem tentar de novo.'
    return { lead, starters }
  },
  retry: (name: string) => 'Tentar de novo com ' + name,
  count: (n: number) =>
    n === 1 ? '1 título em comum' : n + ' títulos em comum',
  help: 'Neste aparelho, cada pessoa vota na sua vez. Comecem por quem é mais seletivo. A votação pode incluir títulos extras sem mudar o Cartaz. Se alguém for votar em outro aparelho, escolham “Votar por link”.',
  individual: 'Votar por link',
  start: (name: string) => 'Começar com ' + name,
}

const voteLabels = {
  willing: 'Topo',
  want: 'Quero',
  no: 'Não',
  seen: 'Já vi',
  love: 'Gostei muito',
  back: 'Voltar',
  like: 'Gostei',
  dislike: 'Não gostei',
  hate: 'Odiei',
} as const

const reactions = {
  left: 'dislike',
  down: 'hate',
  up: 'love',
  right: 'like',
} as const

export const sharedSides = {
  vote: { left: 'no', down: 'seen', up: 'want', right: 'willing' },
  rewatch: { left: 'no', down: 'back', up: 'want', right: 'willing' },
  reaction: reactions,
  proposal: reactions,
} as const
export type SharedStage = keyof typeof sharedSides
export type SharedChoice = keyof typeof voteLabels

export const practiceSteps = [
  {
    vote: 'willing',
    title: voteLabels.willing,
    direction: 'para a direita',
    side: 'right',
    arrow: '→',
  },
  {
    vote: 'no',
    title: voteLabels.no,
    direction: 'para a esquerda',
    side: 'left',
    arrow: '←',
  },
  {
    vote: 'want',
    title: voteLabels.want,
    direction: 'para cima',
    side: 'up',
    arrow: '↑',
  },
  {
    vote: 'seen',
    title: voteLabels.seen,
    direction: 'para baixo',
    side: 'down',
    arrow: '↓',
  },
  { vote: 'love', title: voteLabels.love, stage: 'proposal' },
  { vote: 'willing', title: voteLabels.willing, stage: 'rewatch' },
] as const

export function sharedResponse(vote: SharedVote) {
  if (vote === 'love-want') return { response: 'want', rewatch: true } as const
  if (vote === 'love-willing')
    return { response: 'willing', rewatch: true } as const
  return { response: vote, rewatch: false } as const
}

export const sharedQuestion = (stage: Exclude<SharedStage, 'vote'>) =>
  stage === 'rewatch' ? 'Veria de novo hoje?' : 'O que achou?'

export function sharedAnswer(
  stage: SharedStage,
  choice: SharedChoice | SharedVote,
) {
  if (choice === 'seen' || choice === 'back') return 'reaction'
  if (choice === 'love') return 'rewatch'
  if (stage === 'rewatch') {
    if (choice === 'want') return 'love-want'
    if (choice === 'willing') return 'love-willing'
    if (choice === 'no') return 'love'
  }
  return choice
}
/** "4,5 estrelas", never cut at the end of a line. */
const proposed = (rating: number) => starsAmount(rating).replace(' ', '\u00a0')

const proposedLabels = {
  ...voteLabels,
  love: 'Gostei muito · ' + proposed(9),
  like: 'Gostei · ' + proposed(7),
  dislike: 'Não gostei · ' + proposed(4),
  hate: 'Odiei · ' + proposed(2),
}
export const voteLabel = (vote: SharedChoice, stage: SharedStage) =>
  (stage === 'proposal' ? proposedLabels : voteLabels)[vote]

export const firstPractice = { at: 0, errors: 0, hint: '' }

export const practiceCue = ({ errors }: typeof firstPractice, still: boolean) =>
  still ? 'still' : errors % 2 ? 'wait' : 'demonstrate'

export function repeatPractice(
  cue: ReturnType<typeof practiceCue>,
  play: () => void,
) {
  if (cue === 'still') return
  if (cue === 'demonstrate') play()
  const timer = setInterval(play, 2000)
  return () => clearInterval(timer)
}

export function tryPractice(
  state: typeof firstPractice,
  action: SharedVote | SharedChoice | 'short',
  input: 'swipe' | 'remote' = 'swipe',
) {
  const step = practiceSteps[state.at]!
  if (action === step.vote)
    return state.at + 1 === practiceSteps.length
      ? null
      : { ...firstPractice, at: state.at + 1 }
  if (input === 'remote')
    return {
      ...state,
      errors: state.errors + 1,
      hint: 'Selecione ' + step.title + ' com o controle.',
    }
  const hint =
    'stage' in step
      ? 'Toque em ' + step.title + '.'
      : action === 'short'
        ? 'Arraste um pouco mais'
        : 'Tente ' + step.direction + '.'
  return { ...state, errors: state.errors + 1, hint }
}

/** A missing acknowledgement may hide a committed vote. Reconcile with
 * the server before accepting any further input, including undo. */
export function votingTransition() {
  let pending = false
  let uncertain = false
  return {
    async run<T>(read: () => Promise<T>, write?: () => Promise<unknown>) {
      if (pending || (uncertain && write)) return undefined
      pending = true
      uncertain = true
      try {
        if (write) await write()
        const next = await read()
        uncertain = false
        return next
      } finally {
        pending = false
      }
    },
  }
}

export type BillboardMark = { swap: boolean; ratings: Record<string, number> }
export type RequestChange = {
  session: string
  version: number
  guide: Record<string, string[]>
  /** `guide` is the whole request: what it leaves out is taken off (#2980). */
  whole?: true
  request?: string
  preset?: string
}
export type BillboardChange = {
  session: string
  version: number
  moods: readonly string[]
  marks: Record<string, BillboardMark>
  bringBack?: string[]
}

export function reactionOptions(stage: Exclude<SharedStage, 'vote'>) {
  const sides = sharedSides[stage]
  const directions =
    stage === 'rewatch'
      ? (['left', 'right', 'up'] as const)
      : (['down', 'left', 'right', 'up'] as const)
  return directions.map((direction) => {
    const choice = sides[direction]
    return {
      direction,
      choice,
      label: choice === 'no' ? 'Hoje não' : voteLabel(choice, stage),
    }
  })
}
