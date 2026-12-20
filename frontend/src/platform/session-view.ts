import { createHash } from 'node:crypto'
import type { Billboard, BillboardFilm, Engine } from '@filmes/engine'
import type {
  SessionCard,
  SessionInvite,
  SessionTonight,
  SessionView,
  SessionVote,
} from '@filmes/finder/session-view'
import type { CardPrediction } from '@filmes/finder/title-card'
import { titleCards } from './title-cards'

// The Sessão's view model (#2156, map #2146, ADR 0017): the one place the
// server says what a Sessão shows. The web's Cartaz and the app's
// `/api/tv/sessao-ler` read what this builds, so the web, the phone and
// the TV show the same list, Presentes, Votos and Hoje é este. Server only.

/** Who looks: a Pessoa (the web's Dono, by her cookie) or a Casa's device,
 * which never sees a Presente's Nota prevista nor her Já vi. */
export type SessionViewer =
  | { readonly kind: 'person'; readonly person: string }
  | { readonly kind: 'casa' }

/** What the engine read of the Sessão. */
export type SessionSource = {
  readonly billboard: Billboard
  /** The Presentes who sent no Votos yet (`sessionWaiting`). */
  readonly waiting: readonly string[]
  /** The day it was opened, ISO. */
  readonly date: string
  /** The Link da Sessão and its Código, while anyone can still join. */
  readonly invite?: SessionInvite | null
  /** Whoever looks may confirm Hoje é este. */
  readonly canConfirm: boolean
  readonly canShareVoting?: boolean
  readonly sharedPlan?: SessionView['sharedPlan']
  readonly responses?: Record<string, Record<string, 'want' | 'willing'>>
  readonly shared?: SessionView['shared']
  /** Who votes on this screen (#2172), her standing Votos by film, while
   * she may vote: a Presente, the Votos open. */
  readonly voter?: {
    readonly votes: Readonly<Record<string, SessionVote>>
  } | null
}

export const namedVotes = (
  members: readonly { person: string; name: string }[],
  responses?: Record<string, 'want' | 'willing'>,
) => {
  const names = (answer: 'want' | 'willing') =>
    members.filter((m) => responses?.[m.person] === answer).map((m) => m.name)
  return { want: names('want'), willing: names('willing') }
}

/** The request as the Cartaz's label says it, without the IMDb floor that
 * holds for every Recomendação. */
const requestLabel = ({ request }: Billboard) =>
  [request.who, ...request.parts.filter((part) => part !== request.floor)]
    .filter(Boolean)
    .join(' · ')

/** Her Nota prevista of a film, where the Cartaz has one. */
function predictionOf(
  film: BillboardFilm,
  viewer: SessionViewer,
): CardPrediction | undefined {
  if (viewer.kind !== 'person') return undefined
  const mine = film.predictedRatings.find((p) => p.person === viewer.person)
  return mine && { value: mine.value, confidence: mine.confidence ?? 0 }
}

/** Each film of the list with its title card, on its number. */
async function cardsOf(
  engine: Engine,
  billboard: Billboard,
  viewer: SessionViewer,
): Promise<SessionCard[]> {
  const person = viewer.kind === 'person' ? viewer.person : null
  const cards = await titleCards(
    engine,
    person,
    billboard.films.map((film) => {
      const predicted = predictionOf(film, viewer)
      return predicted ? { id: film.id, predicted } : { id: film.id }
    }),
  )
  const cardOf = new Map(cards.map((card) => [card.id, card]))
  return billboard.films.flatMap((film) => {
    const card = cardOf.get(film.id)
    if (!card) return []
    return [
      {
        ...card,
        number: film.position,
        ...(film.new && { new: true as const }),
        ...(film.outsideRequest && { outsideRequest: film.outsideRequest }),
        ...(film.nomination && { nomination: film.nomination }),
      },
    ]
  })
}

/** Each card with the standing Voto on it of who votes here. */
const withVotes = (
  cards: SessionCard[],
  votes: Readonly<Record<string, SessionVote>> | undefined,
): SessionCard[] =>
  votes
    ? cards.map((card) => {
        const vote = votes[card.id]
        return vote ? { ...card, vote } : card
      })
    : cards

/** Tonight's film, with its poster from the list. */
function tonightOf(
  billboard: Billboard,
  cards: readonly SessionCard[],
): SessionTonight | undefined {
  const tonight = billboard.tonight
  if (!tonight) return undefined
  const poster = cards.find((card) => card.id === tonight.film)?.poster
  return {
    film: tonight.film,
    title: tonight.title,
    ...(poster && { poster }),
    ...(tonight.confirmed && { confirmed: true as const }),
    ...(tonight.match && { match: true as const }),
  }
}

/** A short hash of what the view says: a device that has it gets
 * `{same: true}` instead of the view again. */
const revisionOf = (view: Omit<SessionView, 'revision'>) =>
  createHash('sha256')
    .update(JSON.stringify(view))
    .digest('base64url')
    .slice(0, 16)

async function sharedResults(
  engine: Engine,
  source: SessionSource,
  members: SessionView['members'],
) {
  const { shared, responses } = source
  if (!source.canShareVoting || !shared?.choosing || !responses) return {}
  const matches = await titleCards(
    engine,
    null,
    shared.films.map((id) => ({ id })),
  )
  return {
    matches: matches.map((card, index) => ({
      ...card,
      number: index + 1,
      namedVotes: namedVotes(members, responses[card.id]),
    })),
  }
}

/** The Sessão as `viewer` sees it. */
export async function sessionView(
  engine: Engine,
  source: SessionSource,
  viewer: SessionViewer,
): Promise<SessionView> {
  const { billboard, waiting, date } = source
  const waitingSet = new Set(waiting)
  const cards = withVotes(
    await cardsOf(engine, billboard, viewer),
    source.voter?.votes,
  )
  const tonight = tonightOf(billboard, cards)
  const allYes = billboard.tonight?.allYes ?? []
  const turn = source.canShareVoting ? source.shared : undefined
  const current =
    turn?.films[turn.at] ??
    (source.responses && tonight?.confirmed ? tonight.film : undefined)
  const [extra] =
    current && !turn?.choosing && !cards.some((c) => c.id === current)
      ? await titleCards(engine, null, [{ id: current }])
      : []
  const members = billboard.attendees.map((p) => ({
    person: p.slug,
    name: p.name,
    initial: p.initial,
    color: p.color,
    voted: !waitingSet.has(p.slug),
  }))
  const view: Omit<SessionView, 'revision'> = {
    id: billboard.session,
    date,
    ...(billboard.kind === 'show' && { kind: 'show' as const }),
    open: billboard.open,
    members,
    request: requestLabel(billboard),
    ...(billboard.shortfall && { shortfall: billboard.shortfall }),
    ...(await sharedResults(engine, source, members)),
    ...(extra && {
      sharedCard: {
        ...extra,
        number: (turn?.at ?? 0) + 1,
        ...(source.responses && {
          namedVotes: namedVotes(members, source.responses[extra.id]),
        }),
      },
    }),
    cards: source.responses
      ? cards.map((card) => ({
          ...card,
          namedVotes: namedVotes(members, source.responses?.[card.id]),
        }))
      : cards,
    ...(tonight && { tonight }),
    ...(allYes.length > 0 && { allYes: [...allYes] }),
    ...(billboard.open &&
      !tonight?.confirmed &&
      votingOptions(source, waitingSet)),
  }
  return { ...view, revision: revisionOf(view) }
}

function votingOptions(source: SessionSource, waiting: ReadonlySet<string>) {
  const { invite, canConfirm, voter } = source
  return {
    ...(invite && { invite }),
    ...(canConfirm && { canConfirm: true as const }),
    ...sharedOptions(source, waiting),
    ...(voter && { canVote: true as const }),
  }
}

function sharedOptions(
  { canShareVoting, shared, sharedPlan, billboard }: SessionSource,
  waiting: ReadonlySet<string>,
) {
  if (!canShareVoting) return {}
  if (shared) return { shared }
  const { attendees } = billboard
  return attendees.length >= 2 && attendees.every((p) => waiting.has(p.slug))
    ? { canShareVoting: true as const, sharedPlan }
    : {}
}
