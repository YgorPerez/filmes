import { STAR_SCALE } from '@filmes/finder/stars'
import {
  cardInfo,
  newSeasonText,
  type SeenMark,
} from '@filmes/finder/title-card'
import type { HomeFilm } from './finder-home'
import { Icon } from './icons'
import { Poster } from './poster'
import { cx } from './cx'
import { Skeleton, SkeletonText } from './skeleton'
import { Stars } from './stars'

/** The link around a card: the whole card opens the title. */
export const CARD_LINK =
  'group block rounded-md font-ui text-fg no-underline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand-ink'

type ReleaseCaption = {
  date: string
  /** Where it opens: the cinema, a service, or what it is (#4084). */
  place?: string
  originalTitle?: string | null
}

type FinderCardProps = {
  film: HomeFilm
  priority?: boolean
  caption?: boolean
  heading?: 'h2' | 'h3'
  sizes?: string
  open?: boolean
  /** A `CardMenu` stands beside the title: leaves it the room. */
  menu?: boolean
  release?: ReleaseCaption
  /** Over the poster's upper corner: the one thing the card must not
   * lose (Escolha do app, Novo). */
  seal?: string
}

/** The Finder's one title card (#1973), on every screen since #2718: the poster with her Já vi (#2151),
 * a thin bar along its bottom edge for what she saw and the episode tag of
 * a series, then the caption (#2940). The link around it carries the
 * words (`cardLabel`). A page whose heading already names the title
 * draws it without the caption. */
export function FinderCard({
  film,
  priority = false,
  caption = true,
  heading,
  sizes,
  open,
  menu = false,
  release,
  seal,
}: FinderCardProps) {
  const facts = cardInfo(film)
  const { percent } = facts
  return (
    <div className="@container title-card flex min-w-0 flex-col gap-1.5">
      <div aria-hidden="true" className="relative">
        <Poster
          src={film.poster}
          title={film.title}
          sizes={
            sizes ??
            '(min-width: 1024px) 160px, (min-width: 640px) 144px, 112px'
          }
          priority={priority}
          fraction={percent > 0 ? percent / 100 : undefined}
          className={cx(
            // Until its page comes (`early-press-script.ts`).
            'transition-[scale,opacity] duration-(--duration-state) ease-(--ease-house) group-data-going:opacity-60 motion-safe:group-active:scale-[0.98] motion-safe:group-data-going:scale-[0.98] motion-safe:group-data-pressed:scale-[0.98]',
            open && 'outline-2 outline-offset-2 outline-brand-ink',
          )}
        />
        {seal && (
          <span className="absolute top-1.5 left-1.5 rounded-xs bg-mark px-1.5 py-0.5 font-ui text-overline text-on-mark">
            {seal}
          </span>
        )}
        <span className="absolute bottom-1.5 left-1.5 flex flex-col items-start gap-1">
          {film.episode && (
            <span className="rounded-xs bg-canvas px-1.5 text-caption text-fg tabular-nums">
              {film.episode.code}
            </span>
          )}
          {film.seen != null && <SeenSeal mark={film.seen} />}
        </span>
      </div>
      {caption && (
        <CardCaption
          title={film.title}
          year={newSeasonText(film) ?? film.year}
          menu={menu}
          heading={heading}
          facts={facts}
          release={release}
        />
      )}
    </div>
  )
}

/** Her Já vi over the poster's foot: her Nota in stars, or a check for a
 * title she saw without one (#2964). Every length is of its text's size, and
 * the text stops growing where the poster's width (the `@container` around
 * it) ends (#3180). */
export function SeenSeal({ mark }: { mark: SeenMark }) {
  return (
    <span
      className="inline-flex h-[1.75em] items-center rounded-sm bg-canvas text-title-s text-fg"
      style={{
        fontSize: 'min(var(--text-title-s), 19cqi)',
        paddingInline: '0.5em',
      }}
    >
      {mark === 'seen' ? (
        <Icon name="check" className="size-[1.125em]" />
      ) : (
        <Stars rating={mark} className="[&_svg]:size-[1.25em]" />
      )}
    </span>
  )
}

/** The title on one line, then the year and one score (#2940): the Nota
 * prevista, or the IMDb rating where there is none. Both lines are there on
 * every card, so a shelf keeps one height. A narrow card leaves "pra você"
 * out, and the narrowest the year; a score that still does not fit drops off
 * the line whole. */
function CardCaption({
  title,
  year,
  heading,
  facts,
  release,
  menu,
}: {
  title: string
  /** Or the season the card stands for. */
  year?: number | string | null
  heading?: 'h2' | 'h3'
  release?: ReleaseCaption
  facts: ReturnType<typeof cardInfo>
  menu: boolean
}) {
  const Title = heading ?? 'span'
  const { prediction, imdb } = facts
  return (
    <div data-card-caption="" className="flex flex-col gap-0.5">
      <Title
        aria-hidden={Title === 'span'}
        className={cx(
          'truncate text-title-s font-semibold leading-tight text-fg',
          menu && 'pr-6',
        )}
      >
        {title}
      </Title>
      <span
        aria-hidden="true"
        data-card-fact
        className="flex h-lh flex-wrap gap-x-2 overflow-hidden text-caption text-fg-2 tabular-nums"
      >
        {release ? (
          <span>{release.date}</span>
        ) : (
          year && <span className="hidden @min-[5.25rem]:inline">{year}</span>
        )}
        {prediction === undefined ? (
          imdb && <span>{imdb}</span>
        ) : (
          <span className="inline-flex gap-1 font-semibold text-mark-ink">
            <Stars rating={prediction} predicted />
            <span className="hidden @min-[8.5rem]:inline">
              {STAR_SCALE.forYou}
            </span>
          </span>
        )}
      </span>
      {release && <ReleaseLines {...release} />}
    </div>
  )
}

/** Under a release's date, each on a line of its own. */
function ReleaseLines({ place, originalTitle }: ReleaseCaption) {
  return [place, originalTitle].filter(Boolean).map((line) => (
    <span
      key={line}
      aria-hidden="true"
      className="truncate text-caption text-fg-2"
    >
      {line}
    </span>
  ))
}

/** The card while it loads: the same box, so the grid does not move. */
export function FinderCardSkeleton({
  className,
  caption = true,
}: {
  className?: string
  /** As the card's. */
  caption?: boolean
}) {
  return (
    <div aria-hidden="true" className={cx('flex flex-col gap-1.5', className)}>
      <Skeleton shape="md" className="aspect-[2/3]" />
      {caption && (
        <div className="flex flex-col gap-0.5">
          <SkeletonText width="85%" className="text-title-s" />
          <SkeletonText width="55%" className="text-caption" />
        </div>
      )}
    </div>
  )
}

/** A shelf while it loads: its title's bar and a row of card skeletons. */
export function ShelfRowSkeleton() {
  return (
    <div aria-hidden="true" className="flex flex-col gap-group">
      <Skeleton className="h-6 w-2/5" />
      <div className="-mx-gutter flex gap-group overflow-hidden px-gutter">
        {[0, 1, 2, 3].map((n) => (
          <FinderCardSkeleton
            key={n}
            className="w-[7.25rem] shrink-0 min-[600px]:w-36"
          />
        ))}
      </div>
    </div>
  )
}
