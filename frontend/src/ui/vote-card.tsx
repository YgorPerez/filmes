import type { CSSProperties, RefObject } from 'react'
import { Fragment, useId } from 'react'
import type { VoteDeck } from '#/platform/session-votes'
import { AgeRating } from './age-rating'
import { KitIcon as Icon } from './kit/icon'
import { NewSticker, Sticker } from './session-marks'
import { PosterCover } from './kit/tape-case'
import { VOTES } from './session-votes.copy'
import { GROW, type useSwipe, type Vote } from './vote-swipe'
import { FilmTitle } from './kit/film-title'
import { useHydrated } from './kit/fetch-form'

// One film's card on the swipe's deck (#420, the Dono's choice of
// 2026-11-28: Tinder's card): the whole poster at the deck's width, with
// rounded corners and no crop, and over its bottom, on a gradient into the
// case's black, the title, the facts and the round arrow to the full
// sheet. That gradient is the one DESIGN.md allows (The Flat Color Rule),
// and this file the only one the lint lets draw it.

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

/** "previsto pra você 8,3": her own Nota prevista, if the engine has one. */
function ownPrediction(film: Film, viewer: string | null): string | null {
  const own = film.sheet?.predictedRatings.find((p) => p.person === viewer)
  return own ? VOTES.predicted(own.text) : null
}

/** Her first reason to like the film (#939): the strongest line of her
 * own Evidence that does not weigh against it. */
function ownReason(film: Film): string | null {
  return film.sheet?.lines.find((line) => !line.against)?.text ?? null
}

/** The sticker a card dragged near each line gets: SIM green, NÃO the
 * pink of TROCAR (a não is one), and the two "vi" the JÁ VI one. */
const STAMPS = {
  yes: { kind: 'yes', text: VOTES.stampYes },
  no: { kind: 'swap', text: VOTES.stampNo },
  never: { kind: 'swap', text: VOTES.stampNo },
  like: { kind: 'seen', text: VOTES.stampLike },
  dislike: { kind: 'seen', text: VOTES.stampDislike },
} as const

/** Where each sticker goes on the poster: SIM on the left, as the card
 * leaves to the right, NÃO on the right, the two "vi" in the middle,
 * away from the edge the card leaves by. */
const STAMP_PLACE: Readonly<Record<Vote, string>> = {
  yes: 'top-2xl left-2xl',
  no: 'top-2xl right-2xl',
  never: 'top-2xl right-2xl',
  like: 'top-1/3 left-1/2 -translate-x-1/2',
  dislike: 'top-2xl left-1/2 -translate-x-1/2',
}

/** The card's width: the whole poster (2:3) in the space between the bar
 * and the buttons, at most 460px. */
const CARD_WIDTH = 'min(100cqw, 460px, calc(100cqh * 2 / 3))'

/** The card's place: the top one where the drag or the throw puts it,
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

/** The top card's parts: its heading, the way to the sheet, its sticker
 * and the drag. */
export type Top = {
  heading: RefObject<HTMLHeadingElement | null>
  open: () => void
  stamp: Vote | null
  /** How near the line the drag is, from 0 to 1: the sticker is faint
   * when it shows and whole at the line, where the drag answers. */
  near: number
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
  onTransitionEnd,
}: {
  film: Film
  /** Whoever looks, whose Nota prevista the card shows. */
  viewer: string | null
  top?: Top
  behind?: { progress: number }
  onTransitionEnd?: () => void
}) {
  const titleId = useId()
  const style = cardStyle(top, behind)
  return (
    <article
      aria-labelledby={top ? titleId : undefined}
      aria-hidden={top ? undefined : true}
      inert={!top}
      {...top?.handlers}
      // A mouse drag on the poster would drag the image away instead.
      onDragStart={(event) => event.preventDefault()}
      onTransitionEnd={(event) => {
        if (event.target === event.currentTarget) onTransitionEnd?.()
      }}
      style={style}
      className={`relative grid aspect-[2/3] touch-none place-items-center overflow-hidden rounded-md bg-sunken text-center select-none [grid-area:1/1] ${top ? 'cursor-grab active:cursor-grabbing' : 'motion-reduce:invisible'}`}
    >
      <CardPoster film={film} top={top !== undefined} />
      {top?.stamp && <Stamp vote={top.stamp} near={top.near} />}
      {/* The card behind keeps its words out of sight until it comes up:
          a drag shows its poster at the edge, not a second title and
          reason through the gap (#1298). */}
      <div
        style={behind ? { opacity: behind.progress } : undefined}
        className="absolute inset-x-0 bottom-0 flex items-end gap-md bg-linear-to-b from-transparent via-case/85 via-40% to-case px-2xl pt-28 pb-2xl text-left text-fg"
      >
        <CardText
          film={film}
          titleId={titleId}
          heading={top?.heading}
          prediction={ownPrediction(film, viewer)}
          synopsis={film.sheet?.synopsis ?? null}
          reason={ownReason(film)}
        />
        {top && <MoreButton open={top.open} />}
      </div>
    </article>
  )
}

/** The whole poster, larger than the card's; the title without one. */
function CardPoster({ film, top }: { film: Film; top: boolean }) {
  return (
    <PosterCover
      src={film.card?.poster ?? null}
      title={film.title}
      alt=""
      sizes="(min-width: 540px) 460px, 95vw"
      load={top ? 'priority' : 'eager'}
      fallback={
        // A long word wraps whole inside the card, never cut at its edge
        // (#1105).
        <span
          aria-hidden="true"
          className="mb-[40%] max-w-full min-w-0 px-2xl text-display font-stretch-condensed text-balance break-words hyphens-auto text-fg-2"
        >
          {film.title}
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
      className="grid size-touch shrink-0 cursor-pointer place-items-center rounded-full border border-line-strong bg-raised text-fg disabled:cursor-default disabled:opacity-60"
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
  prediction: string | null
  synopsis: string | null
  reason: string | null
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
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-2xs">
      {/* A film that came in after her last Voto (#380), over the
          title, which keeps the column's whole width for its three
          lines (round 3 of #420). */}
      {film.new && <NewSticker className="mb-2xs self-start" />}
      <FilmTitle
        as="h2"
        id={titleId}
        titleRef={heading}
        tabIndex={heading ? -1 : undefined}
        title={film.title}
        original={film.card?.originalTitle}
        titleClassName="line-clamp-3 min-w-0 text-display font-stretch-condensed text-balance outline-none"
        originalClassName="truncate text-fg-2"
      />
      {/* The ClassInd badge (#573) and the public facts, then her own
          Nota prevista on its line: the facts line stays short and never
          wraps into a dot (rounds 2 to 5 of #420). Each fact stays
          whole. */}
      <div className="flex items-center gap-sm">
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
      {prediction && (
        <p className="text-caption text-fg tabular-nums">{prediction}</p>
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

/** The sticker of the Voto the drag is near, faint where it shows and
 * whole at the line. */
function Stamp({ vote, near }: { vote: Vote; near: number }) {
  return (
    <span className={`absolute ${STAMP_PLACE[vote]}`} style={{ opacity: near }}>
      {/* A stamp the size of the card it marks, read at arm's length
          as the drag nears the line, not the poster corner's 11.5px
          seal (#1238). */}
      <Sticker
        kind={STAMPS[vote].kind}
        className="rounded-sm px-3 py-1.5 text-title-m whitespace-nowrap"
      >
        {STAMPS[vote].text}
      </Sticker>
    </span>
  )
}
