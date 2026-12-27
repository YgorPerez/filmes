import { createHash } from 'node:crypto'
import type { Billboard, BillboardFilm, Engine } from '@filmes/engine'
import type {
  SessionCard,
  SharedVotingCard,
  SessionInvite,
  SessionTonight,
  SessionView,
  SessionVote,
} from '@filmes/finder/session-view'
import type { CardPrediction } from '@filmes/finder/title-card'
import {
  groupReasons,
  joinNames,
  publicReason,
  reasonSides,
  rowReason,
  withoutFactLine,
} from '@filmes/finder/session-view'
import { evidenceInStars } from '@filmes/engine/star-wording'
import { sessionSourceText } from '#/ui/account-labels'
import { catalogDetails } from './title-page'
import { titleCards } from './title-cards'
import { warmSession } from './warm-titles'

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
  /** Her own phone, and she is a Presente: the cards say each one's reasons
   * (#2957). The web's rows read them from the Cartaz itself. */
  readonly evidence?: boolean
  /** The Presentes who sent no Votos yet (`sessionWaiting`). */
  readonly waiting: readonly string[]
  /** The day it was opened, ISO. */
  readonly date: string
  /** Only Como foi told it (`isPartial`). */
  readonly partial?: boolean
  /** The Link da Sessão and its Código, while anyone can still join. */
  readonly invite?: SessionInvite | null
  /** Whoever looks may confirm Hoje é este. */
  readonly canConfirm: boolean
  readonly editor?: SessionView['editor']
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

type Reasons = Pick<SessionCard, 'reason' | 'reasons' | 'why'>

const publicReasons = (film: BillboardFilm): Reasons => {
  const text = publicReason(film)
  return text ? { reason: { text } } : {}
}

/** The film's reasons with their numbers (#3826), if its Sessão has them. */
function numberedReasons(
  film: BillboardFilm,
  billboard: Billboard,
  named: (slugs: readonly string[]) => string[],
): Pick<SessionCard, 'reasons'> {
  if (!film.reasons) return {}
  const { attendees, open } = billboard
  const row = rowReason(film.reasons, attendees)
  const seen = named(film.seen)
  return {
    reasons: {
      ...(row && { row }),
      sides: reasonSides(film.reasons, attendees, sessionSourceText, open),
      notes: [
        ...(seen.length > 0
          ? [`${joinNames(seen)} ${seen.length === 1 ? 'já viu' : 'já viram'}`]
          : []),
        ...(film.withoutFact.length > 0
          ? [withoutFactLine(named(film.withoutFact), billboard)]
          : []),
      ],
    },
  }
}

/** Each film's reasons for a Presente on her own phone. An app up to
 * 1.2.0-beta.60 (1139) reads `reason` and `why` alone, and draws three dots
 * by each `strength` of `why`: without it, three empty ones. `strength`
 * goes, with `installedApp`, when no phone or TV has an app that old. */
function evidenceOf(billboard: Billboard) {
  const { attendees } = billboard
  const labels = new Map(attendees.map((p) => [p.slug, p.label]))
  const named = (slugs: readonly string[]) =>
    slugs.map((slug) => labels.get(slug) ?? slug)
  const lineOf = (line: BillboardFilm['lines'][number]) => ({
    text: evidenceInStars(line.text),
    who: named(line.people),
    ...(line.strength && { strength: line.strength }),
    ...(line.source && { source: sessionSourceText(line.source) }),
    ...(line.against && { against: true as const }),
  })
  return (film: BillboardFilm): Reasons => {
    const strongest = film.rowLine && film.lines[film.rowLine.list]
    return {
      ...numberedReasons(film, billboard, named),
      ...(strongest && { reason: lineOf(strongest) }),
      why: {
        lines: film.lines.map(lineOf),
        withoutFact: named(film.withoutFact),
      },
    }
  }
}

/** Each film of the list with its title card, on its number. */
async function cardsOf(
  engine: Engine,
  billboard: Billboard,
  viewer: SessionViewer,
  reasonsOf: (film: BillboardFilm) => Reasons,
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
        ...reasonsOf(film),
        groupTitle: {
          reasons: groupReasons(film, billboard),
          ...(film.synopsis && { synopsis: film.synopsis }),
          ...(film.watchProviders && { watch: film.watchProviders }),
          about: {
            ...catalogDetails(film.details),
            imdbUrl: film.imdbUrl,
            ...(film.trailer && { trailer: film.trailer }),
          },
        },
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
  const card = cards.find((item) => item.id === tonight.film)
  return {
    film: tonight.film,
    title: card?.title ?? tonight.title,
    ...(card?.secondTitle && { secondTitle: card.secondTitle }),
    ...(card?.poster && { poster: card.poster }),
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

// Both hosts keep the engine's order, including extras and ranked matches.
// Only the authorized shared read supplies responses.
export async function sharedVotingCards(
  engine: Engine,
  members: readonly { person: string; name: string }[],
  responses: SessionSource['responses'],
  turn: SessionSource['shared'],
  confirmed?: string,
) {
  const ids = turn?.films ?? (confirmed && responses ? [confirmed] : [])
  const titles = ids.length
    ? await titleCards(
        engine,
        null,
        ids.map((id) => ({ id })),
      )
    : []
  const byId = new Map(titles.map((card) => [card.id, card]))
  const deck: SharedVotingCard[] = ids.map((id, index) => ({
    ...(byId.get(id) ?? { id, title: id }),
    number: index + 1,
    ...(responses && { namedVotes: namedVotes(members, responses[id]) }),
  }))
  return {
    deck,
    current: turn?.choosing ? undefined : deck[turn?.at ?? 0],
    matches: turn?.choosing && responses ? deck : undefined,
  }
}

/** The Sessão as `viewer` sees it. */
export async function sessionView(
  engine: Engine,
  source: SessionSource,
  viewer: SessionViewer,
): Promise<SessionView> {
  const { billboard, waiting, date } = source
  warmSession(engine, billboard)
  const waitingSet = new Set(waiting)
  const cards = withVotes(
    await cardsOf(
      engine,
      billboard,
      viewer,
      source.evidence ? evidenceOf(billboard) : publicReasons,
    ),
    source.voter?.votes,
  )
  const tonight = tonightOf(billboard, cards)
  const allYes = billboard.tonight?.allYes ?? []
  const turn = source.canShareVoting ? source.shared : undefined
  const members = billboard.attendees.map((p) => ({
    person: p.slug,
    name: p.name,
    initial: p.initial,
    color: p.color,
    voted: !waitingSet.has(p.slug),
  }))
  const { current, matches } = await sharedVotingCards(
    engine,
    members,
    source.responses,
    turn,
    tonight?.confirmed ? tonight.film : undefined,
  )
  const view: Omit<SessionView, 'revision'> = {
    id: billboard.session,
    date,
    ...(billboard.kind === 'show' && { kind: 'show' as const }),
    ...(billboard.anime && { anime: true as const }),
    open: billboard.open,
    ...(source.partial && { partial: true as const }),
    members,
    request: requestLabel(billboard),
    ...(billboard.shortfall && { shortfall: billboard.shortfall }),
    ...(matches && { matches }),
    ...(current &&
      !cards.some((card) => card.id === current.id) && { sharedCard: current }),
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
    ...(source.editor && { editor: source.editor }),
    ...(invite && { invite }),
    ...(canConfirm &&
      (!source.shared || source.shared.choosing) && {
        canConfirm: true as const,
      }),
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
