import {
  type CSSProperties,
  type RefObject,
  Fragment,
  useEffect,
  useId,
  useState,
} from 'react'
import { evidenceInStars } from '@filmes/engine/star-wording'
import type { VoteDeck } from '#/platform/session-votes'
import { AgeRating } from './film-details'
import { InlineIcon as Icon } from './ds/icons'
import { NewBadge } from './session-frame'
import { TmdbImage } from './ds/tmdb-image'
import { PosterCover } from './ds/film-cover'
import { VOTES } from './vote-sides'
import { GROW, type useSwipe, type Cue } from './vote-sides'
import { SwipeStamp } from './session-frame'
import { FilmTitle } from './ds/film-cover'
import { Stars } from './ds/stars'
import { useHydrated } from './post-form'

// One film's card on the swipe's deck (#420, the Dono's choice of 2026-11-28: Tinder's card): the whole poster at the
// deck's width, with rounded corners and no crop, and over its bottom, on a gradient into the case's black, the
// title, the facts and the round arrow to the full sheet. That gradient is the one DESIGN.md allows (The Flat Color
// Rule), and this file the only one the lint lets draw it.

type Film = VoteDeck['films'][number]

/** "2012 · 1h44 · 7,6 IMDb", after the ClassInd badge: the year, the runtime and the IMDb
 * rating. */
function cardFacts(film: Film): string[] {
  const { card } = film
  return [
    ...(card?.year ? [String(card.year)] : []),
    ...(card?.duration ? [card.duration] : []),
    ...(card?.imdbRating ? [VOTES.imdb(card.imdbRating)] : []),
  ]
}

/** Her own Nota prevista, 1 to 10, if the engine has one. */
const ownPrediction = (film: Film, viewer: string | null) =>
  film.sheet?.predictedRatings.find((p) => p.person === viewer)?.value ?? null

/** Her first reason to like the film (#939): the one of hers that counts
 * most and is not against it; in a Sessão from before the reasons with
 * their numbers (#3826), her strongest line. */
function ownReason(film: Film): string | null {
  const reasons = film.sheet?.reasons
  if (reasons)
    return (
      reasons.flatMap((theirs) => theirs.reasons).find((r) => !r.against)
        ?.text ?? null
    )
  const line = film.sheet?.lines.find(({ against }) => !against)
  return line ? evidenceInStars(line.text) : null
}

/** The card's width: the whole poster (2:3) in the space between the bar
 * and the buttons, at most 460px. */
const CARD_WIDTH = 'min(100cqw, 460px, calc(100cqh * 2 / 3))'

/** The card's place: the top one where the drag puts it,
 * the one behind smaller, growing as the top one goes. */
const cardStyle = (
  top: Top | undefined,
  behind: { progress: number } | undefined,
): CSSProperties =>
  top
    ? { ...top.style, width: CARD_WIDTH }
    : {
        width: CARD_WIDTH,
        transform: `scale(${0.94 + 0.06 * (behind?.progress ?? 0)})`,
        transition: GROW,
      }

/** The top card's parts: its heading, the way to the sheet, its stamp
 * and the drag. */
export type Top = {
  heading?: RefObject<HTMLHeadingElement | null>
  open?: () => void
  example?: RefObject<HTMLElement | null>
  /** The answer the card shows (`Cue`, #1340): from a drag or
   * a tutorial. */
  cue: Cue | null
  handlers: ReturnType<typeof useSwipe>['handlers']
  style: CSSProperties
}

/** One film's card: the whole poster, and over its bottom the title, the
 * facts and the way to its full sheet. The `top` card is the one she
 * drags and taps; the one `behind` it waits smaller, hidden from a screen
 * reader, and grows as the top one goes (`progress`). */
export function VoteCard({
  film,
  viewer,
  top,
  behind,
}: {
  film: Film
  /** Whoever looks, whose Nota prevista the card shows. */
  viewer: string | null
  top?: Top
  behind?: { progress: number }
}) {
  const titleId = useId()
  const style = cardStyle(top, behind)
  return (
    <article
      ref={top?.example}
      aria-labelledby={top ? titleId : undefined}
      aria-hidden={top ? undefined : true}
      inert={!top}
      {...top?.handlers}
      // A mouse drag on the poster would drag the image away instead.
      onDragStart={(event) => event.preventDefault()}
      style={style}
      className={`relative grid aspect-[2/3] touch-none place-items-center overflow-hidden rounded-md bg-sunken text-center select-none [grid-area:1/1] ${top ? 'cursor-grab active:cursor-grabbing' : 'motion-reduce:invisible'}`}
    >
      {top?.example && !film.card?.poster ? (
        <Icon name="film" className="size-16 text-fg-2" />
      ) : (
        <CardPoster film={film} top={top !== undefined} />
      )}
      {top?.cue && <SwipeStamp {...top.cue} />}
      {/* The card behind keeps its words out of sight until it comes up:
          a drag shows its poster at the edge, not a second title and
          reason through the gap (#1298). */}
      <div
        style={behind ? { opacity: behind.progress } : undefined}
        className="absolute inset-x-0 bottom-0 flex items-end gap-2.5 vote-shade px-4 pt-28 pb-4 text-left text-fg"
      >
        <CardText
          film={film}
          titleId={titleId}
          heading={top?.heading}
          prediction={ownPrediction(film, viewer)}
          synopsis={film.sheet?.synopsis ?? null}
          reason={ownReason(film)}
        />
        {top?.open && <MoreButton open={top.open} />}
      </div>
    </article>
  )
}

const POSTER_SIZES = '(min-width: 540px) 460px, 95vw'

/** Only on the narrow deck, and only once both cards have their pictures.
 * A second quick vote can then reuse this exact responsive image (#4846). */
export function AheadPoster({
  stage,
  src,
}: {
  stage: RefObject<HTMLDivElement | null>
  src: string
}) {
  const [ready, setReady] = useState(false)
  useEffect(() => {
    const deck = stage.current
    if (!deck) return
    const narrow = matchMedia('(max-width: 539px)')
    const check = () =>
      setReady(
        narrow.matches &&
          [...deck.querySelectorAll<HTMLImageElement>('article img')].every(
            (img) => img.complete,
          ),
      )
    check()
    deck.addEventListener('load', check, true)
    deck.addEventListener('error', check, true)
    narrow.addEventListener('change', check)
    return () => {
      deck.removeEventListener('load', check, true)
      deck.removeEventListener('error', check, true)
      narrow.removeEventListener('change', check)
    }
  }, [stage])
  return ready ? (
    <TmdbImage
      hidden
      alt=""
      src={src}
      kind="poster"
      sizes={POSTER_SIZES}
      load="eager"
      fetchPriority="low"
    />
  ) : null
}

/** The whole poster, larger than the card's; the title without one. */
function CardPoster({ film, top }: { film: Film; top: boolean }) {
  return (
    <PosterCover
      src={film.card?.poster ?? null}
      title={film.title}
      alt=""
      sizes={POSTER_SIZES}
      load={top ? 'priority' : 'eager'}
      fallback={
        // A long word wraps whole inside the card, never cut at its edge
        // (#1105) nor broken inside (#1426): the type follows the card.
        <span aria-hidden="true" className="@container mb-[40%] w-full">
          <span className="card-title block px-4 font-stretch-condensed text-balance text-fg-2">
            {film.title}
          </span>
        </span>
      }
    />
  )
}

/** The way to the film's full sheet: "i", never an arrow, which is a
 * Voto's key (#939). Before the page hydrates it opens nothing, so it
 * waits disabled, as the Voto buttons do: a tap then would be lost (#984). */
function MoreButton({ open }: { open: () => void }) {
  const live = useHydrated()
  return (
    <button
      type="button"
      onClick={open}
      disabled={!live}
      aria-label={VOTES.more}
      className="grid size-control shrink-0 cursor-pointer place-items-center rounded-full border border-line-strong bg-raised text-fg disabled:cursor-default disabled:opacity-60"
    >
      <Icon name="info" className="size-6" />
    </button>
  )
}

type CardTextProps = {
  film: Film
  titleId: string
  /** The top card's title, which takes the focus. */
  heading: RefObject<HTMLHeadingElement | null> | undefined
  prediction: number | null
  synopsis: string | null
  reason: string | null
}

/** The ClassInd badge (#573) and the public facts; her own Nota prevista
 * has its line under them: the facts line stays short and never wraps into
 * a dot (rounds 2 to 5 of #420). Each fact stays whole. */
function CardFacts({ film }: Pick<CardTextProps, 'film'>) {
  return (
    <div className="flex items-center gap-2">
      {film.card?.ageRating && <AgeRating rating={film.card.ageRating} />}
      <p className="text-caption text-fg tabular-nums">
        {cardFacts(film).map((fact, i) => (
          <Fragment key={fact}>
            {i > 0 && ' · '}
            <span className="whitespace-nowrap">{fact}</span>
          </Fragment>
        ))}
      </p>
    </div>
  )
}

/** The card's words over the poster's foot: NOVO, the title, the original
 * title, the ClassInd badge, the public facts, her own Nota prevista, and
 * what the film is about and why it is here: the synopsis's first
 * sentence and her first reason (#939), two lines each at most. */
function CardText({
  film,
  titleId,
  heading,
  prediction,
  synopsis,
  reason,
}: CardTextProps) {
  // A card gains the heading ref when it moves from behind to the front.
  useEffect(() => {
    heading?.current?.focus()
  }, [heading])
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-1">
      {/* A film that came in after her last Voto (#380), over the
          title, which keeps the column's whole width for its three
          lines (round 3 of #420). */}
      {film.new && <NewBadge className="mb-1 self-start" />}
      <FilmTitle
        as="h2"
        id={titleId}
        titleRef={heading}
        tabIndex={heading ? -1 : undefined}
        title={film.title}
        original={film.card?.secondTitle}
        titleClassName="line-clamp-3 min-w-0 text-display font-stretch-condensed text-balance outline-none"
        originalClassName="truncate text-fg-2"
      />
      <CardFacts film={film} />
      {prediction !== null && (
        <p className="text-caption">
          <Stars rating={prediction} predicted forYou />
        </p>
      )}
      {synopsis && (
        <p
          lang={film.sheet?.synopsisLanguage}
          className="line-clamp-2 text-caption text-fg-2"
        >
          {synopsis}
        </p>
      )}
      {/* Her reason is the card's Evidência: read as body text, in the
          normal width, never a condensed caption (#1298). */}
      {reason && <p className="line-clamp-2 text-body-m text-fg">{reason}</p>}
    </div>
  )
}
