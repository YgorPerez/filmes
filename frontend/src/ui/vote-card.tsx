import type { CSSProperties, RefObject } from 'react'
import { useId } from 'react'
import type { VoteDeck } from '#/platform/session-votes'
import { Icon } from './kit/icon'
import { NewSticker, Sticker } from './kit/sticker'
import { PosterCover } from './kit/tape-case'
import { VOTES } from './session-votes.copy'
import { GROW, type useSwipe, type Vote } from './vote-swipe'

// One film's card on the swipe's deck (#420, the Dono's choice of
// 2026-11-28: Tinder's card): the whole poster at the deck's width, with
// rounded corners and no crop, and over its bottom, on a gradient into the
// case's black, the title, the facts and the round arrow to the full
// sheet. That gradient is the one DESIGN.md allows (The Flat Color Rule),
// and this file the only one the lint lets draw it.

type Film = VoteDeck['films'][number]

/** "2012 · 1h44 · IMDb 7,6 · previsto 8,3": the year, the runtime, the
 * IMDb rating and her own Nota prevista. */
function cardFacts(film: Film, viewer: string | null): string[] {
  const { card } = film
  const own = film.sheet?.predictedRatings.find((p) => p.person === viewer)
  return [
    ...(card?.year ? [String(card.year)] : []),
    ...(card?.duration ? [card.duration] : []),
    ...(card?.imdbRating ? [VOTES.imdb(card.imdbRating)] : []),
    ...(own ? [VOTES.predicted(own.text)] : []),
  ]
}

/** The sticker a card dragged near each line gets: SIM green, NÃO the
 * pink of TROCAR (a não is one), and the two "vi" the JÁ VI one. */
const STAMPS = {
  yes: { kind: 'yes', text: VOTES.stampYes },
  no: { kind: 'swap', text: VOTES.stampNo },
  like: { kind: 'seen', text: VOTES.stampLike },
  dislike: { kind: 'seen', text: VOTES.stampDislike },
} as const

/** Where each sticker goes on the poster: SIM on the left, as the card
 * leaves to the right, NÃO on the right, the two "vi" in the middle,
 * away from the edge the card leaves by. */
const STAMP_PLACE: Readonly<Record<Vote, string>> = {
  yes: 'top-2xl left-2xl',
  no: 'top-2xl right-2xl',
  like: 'top-1/3 left-1/2 -translate-x-1/2',
  dislike: 'top-2xl left-1/2 -translate-x-1/2',
}

/** The card's width: the whole poster (2:3) in the space between the bar
 * and the buttons, at most 460px. */
const CARD_WIDTH = 'min(100cqw, 460px, calc(100cqh * 2 / 3))'

/** The top card's parts: its heading, the way to the sheet, its sticker
 * and the drag. */
export type Top = {
  heading: RefObject<HTMLHeadingElement | null>
  open: () => void
  stamp: Vote | null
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
  const style: CSSProperties = top
    ? { ...top.style, width: CARD_WIDTH }
    : {
        width: CARD_WIDTH,
        transform: `scale(${0.94 + 0.06 * (behind?.progress ?? 0)})`,
        transition: GROW,
      }
  const poster = film.card?.poster?.replace('/w342/', '/w780/') ?? null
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
      className={`relative grid aspect-[2/3] touch-none place-items-center overflow-hidden rounded-panel bg-surface-2 text-center font-display text-page-title text-balance text-ink-2 select-none [grid-area:1/1] ${top ? 'cursor-grab active:cursor-grabbing' : 'motion-reduce:invisible'}`}
    >
      <PosterCover
        src={poster}
        title={film.title}
        alt=""
        fallback={
          <span aria-hidden="true" className="mb-[40%] px-2xl">
            {film.title}
          </span>
        }
      />
      {top?.stamp && (
        <Sticker
          kind={STAMPS[top.stamp].kind}
          className={`absolute ${STAMP_PLACE[top.stamp]}`}
        >
          {STAMPS[top.stamp].text}
        </Sticker>
      )}
      <div className="absolute inset-x-0 bottom-0 flex items-end gap-md bg-linear-to-b from-transparent via-case/85 via-40% to-case px-2xl pt-28 pb-2xl text-left text-case-ink">
        <div className="flex min-w-0 flex-1 flex-col gap-2xs">
          <div className="flex items-start gap-sm">
            <h2
              id={titleId}
              ref={top?.heading}
              tabIndex={top ? -1 : undefined}
              className="line-clamp-3 min-w-0 font-display text-page-title text-balance outline-none"
            >
              {film.title}
            </h2>
            {/* A film that came in after her last Voto (#380). */}
            {film.new && <NewSticker className="mt-2xs shrink-0" />}
          </div>
          {film.card?.originalTitle && (
            <p className="truncate font-body text-meta text-case-ink-2">
              {film.card.originalTitle}
            </p>
          )}
          <p className="font-body text-meta text-case-ink tabular-nums">
            {cardFacts(film, viewer).map((fact, i) => (
              <span key={fact} className="whitespace-nowrap">
                {i > 0 && ' · '}
                {fact}
              </span>
            ))}
          </p>
        </div>
        {top && (
          <button
            type="button"
            onClick={top.open}
            aria-label={VOTES.more}
            className="grid size-touch shrink-0 cursor-pointer place-items-center rounded-round border border-case-ink-2 bg-case text-case-ink"
          >
            <Icon name="arrowUp" className="size-6" />
          </button>
        )}
      </div>
    </article>
  )
}
