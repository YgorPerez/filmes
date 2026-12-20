import { cardInfo, seenRating } from '@filmes/finder/title-card'
import type { HomeFilm } from './finder-home'
import { Icon } from './icons'
import { PosterArt } from '@filmes/finder/posters'
import { TmdbImage } from './tmdb-image'
import { coverWordStyle, predictedText } from './nota'
import { cx } from './cx'
import type { ReactNode } from 'react'
import { Skeleton, SkeletonText } from './skeleton'

// Reserve 2:3 before loading. Condensed lettering scales with the longest word (#1462).
export function Poster({
  fraction,
  src,
  title,
  sizes,
  priority = false,
  className,
}: {
  fraction?: number
  src?: string | null
  title: string
  /** The `sizes` of the slot, so the browser picks the right file. */
  sizes?: string
  priority?: boolean
  className?: string
}) {
  return (
    <div
      className={cx(
        'relative aspect-[2/3] overflow-hidden rounded-md bg-sunken',
        className,
      )}
    >
      <PosterArt
        src={src}
        title={title}
        image={(uri, fail) => (
          <TmdbImage
            src={uri}
            onError={fail}
            alt=""
            kind="poster"
            sizes={sizes}
            load={priority ? 'priority' : 'lazy'}
            fetchPriority="auto"
            className="size-full object-cover"
          />
        )}
        lettering={(title) => (
          // The title beside the poster already names the film: the reader
          // hears it once.
          <div aria-hidden="true" lang="pt-BR" className="@container size-full">
            <span
              className="cover-title line-clamp-3 text-fg font-stretch-condensed"
              style={coverWordStyle(title)}
            >
              {title}
            </span>
          </div>
        )}
      />
      <PlaybackBar fraction={fraction} />
    </div>
  )
}

/** How far she got in the title, over a poster's foot: `fraction` is the engine's (`playbackPositions`), only strictly
 * between 0 and 1; without it, no bar. */
export function PlaybackBar({ fraction }: { fraction?: number }) {
  if (fraction === undefined) return null
  return (
    <span className="absolute inset-x-0 bottom-0 h-1 bg-line">
      <span
        className="block h-full bg-brand"
        style={{ width: Math.min(99, fraction * 100) + '%' }}
      />
      <span className="sr-only">
        assistido {Math.min(99, Math.max(1, Math.round(fraction * 100)))}%
      </span>
    </span>
  )
}

/** The Finder's one title card (#1973): the poster with her Já vi (#2151),
 * a thin bar along its bottom edge for what she saw and the episode tag of
 * a series, then the title and the year with the previsto and the IMDb
 * rating. The link around it carries the
 * words (`cardLabel`). A page whose heading already names the title
 * draws it without the caption. */
export function FinderCard({
  film,
  priority = false,
  caption = true,
  heading,
  sizes,
  open,
}: {
  film: HomeFilm
  priority?: boolean
  caption?: boolean
  heading?: 'h2' | 'h3'
  sizes?: string
  open?: boolean
}) {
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
            'transition-transform duration-(--duration-state) ease-(--ease-house) group-active:scale-[0.98]',
            open && 'outline-2 outline-offset-2 outline-brand-ink',
          )}
        />
        <span className="absolute bottom-1.5 left-1.5 flex flex-col items-start gap-1">
          {film.episode && (
            <span className="rounded-xs bg-canvas px-1.5 text-caption text-fg tabular-nums">
              {film.episode.code}
            </span>
          )}
          {film.seen != null && (
            <span className="inline-flex items-center gap-1 rounded-xs border border-line bg-raised px-1.5 py-0.5 font-ui text-overline whitespace-nowrap text-fg tabular-nums">
              <Icon name="check" size={12} />
              {seenRating(film.seen)}
            </span>
          )}
        </span>
      </div>
      {caption && (
        <CardCaption title={film.title} heading={heading} facts={facts} />
      )}
    </div>
  )
}

function CardCaption({
  title,
  heading,
  facts,
}: {
  title: string
  heading?: 'h2' | 'h3'
  facts: ReturnType<typeof cardInfo>
}) {
  const Title = heading ?? 'span'
  const { when, prediction, confidence, imdb } = facts
  return (
    <>
      <Title
        aria-hidden={Title === 'span'}
        className="text-title-s font-semibold leading-tight text-fg wrap-anywhere"
      >
        {title}
      </Title>
      <span
        aria-hidden="true"
        data-card-fact
        className="flex flex-wrap gap-x-1.5 text-caption leading-snug text-fg-2 tabular-nums wrap-anywhere"
      >
        {when && <span className="hidden @min-[6.9rem]:inline">{when}</span>}
        {prediction && (
          <span className="font-semibold text-mark-ink">
            {prediction}
            <span className="hidden @min-[5.8rem]:inline"> · {confidence}</span>
          </span>
        )}
        {imdb && (
          <span
            className={prediction ? 'hidden @min-[4.9rem]:inline' : undefined}
          >
            {imdb}
          </span>
        )}
      </span>
    </>
  )
}

// The film's poster card (#986): the unit of every grid (Explorar, the
// Prateleiras, a Lista). The poster, then the title in two lines at most,
// then one line of facts: the year, the length and, when the app has one
// for whoever looks, her Nota prevista in the aisle light's ink, written
// "previsto 9,7": no star, which read as a rating next to a film the IMDb
// rates lower (#1349); with how sure it is when the engine says,
// "previsto 9,7 · 80%" (#1702). A seal over the poster's corner says one thing the card must not
// lose (Escolha do app, Novo). The whole card is one link; a film the
// app has no page for (a release out of the Catálogo) is the same card
// with no link. `facts` replaces the year and the length when the line
// says something else (a release's date). The card is `relative`: its
// screen reader's line is absolute, and on a shelf that scrolls sideways
// (`shelf-row.tsx`) a containing block outside the row let it escape the
// row's clip and widen the page past a phone's screen (#1279). A `badge`
// sits on the poster's lower corner: a watched mark's Curtidas and
// comments (#1681).

export type PosterCardFilm = {
  fraction?: number
  title: string
  /** The original title, when it differs from `title` (#1971): small, under it. */
  originalTitle?: string | null
  year?: number | null
  /** "2h 22" */
  runtime?: string | null
  posterUrl?: string | null
  /** The Nota prevista for whoever looks, 1 to 10. */
  predicted?: number | null
  /** How sure it is, 0 to 1 (#1702): "previsto 8,5 · 80%". */
  confidence?: number | null
}

export function PosterCard({
  film,
  href,
  seal,
  badge,
  facts: given,
  priority,
  className,
}: {
  film: PosterCardFilm
  /** None: the card is not a link. */
  href?: string
  seal?: string
  /** On the poster's lower right corner, over the image. */
  badge?: ReactNode
  /** The line of facts, in place of the year and the length. */
  facts?: string
  priority?: boolean
  className?: string
}) {
  const facts = given ?? [film.year, film.runtime].filter(Boolean).join(' · ')
  const Box = href === undefined ? 'div' : 'a'
  return (
    <Box
      href={href}
      className={cx(
        'group relative block rounded-md font-ui text-fg no-underline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand-ink',
        className,
      )}
    >
      <div className="relative">
        <Poster
          src={film.posterUrl}
          fraction={film.fraction}
          title={film.title}
          sizes="(min-width: 900px) 180px, 33vw"
          priority={priority}
          className="transition-transform duration-(--duration-state) ease-(--ease-house) group-active:scale-[0.98]"
        />
        {seal && (
          <span className="absolute top-1.5 left-1.5 rounded-xs bg-mark px-1.5 py-0.5 text-overline text-on-mark">
            {seal}
          </span>
        )}
        {badge && (
          <span className="absolute right-1.5 bottom-1.5 flex items-center gap-1 rounded-xs border border-line bg-raised px-1.5 py-0.5 text-caption text-fg tabular-nums">
            {badge}
          </span>
        )}
      </div>
      <h3 className="mt-2 line-clamp-2 text-title-s font-stretch-semi-condensed">
        {film.title}
      </h3>
      {film.originalTitle && (
        <p className="mt-0.5 line-clamp-2 text-caption text-fg-2">
          {film.originalTitle}
        </p>
      )}
      <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-caption text-fg-2 tabular-nums">
        {facts && <span>{facts}</span>}
        {film.predicted != null && (
          <PredictedFact value={film.predicted} confidence={film.confidence} />
        )}
      </p>
    </Box>
  )
}

/** "previsto 8,5 · 80%" in the aisle light's ink (#1349, #1702): the
 * Nota prevista for whoever looks and how sure it is; a screen reader
 * hears whose it is and the word "confiança". */
function PredictedFact({
  value,
  confidence,
}: {
  value: number
  confidence?: number | null
}) {
  const { shown, heard } = predictedText(value, confidence)
  return (
    <span className="font-semibold text-mark-ink">
      <span aria-hidden="true">{shown}</span>
      <span className="sr-only">{heard}</span>
    </span>
  )
}

/** The card while it loads: the same box, so the grid does not move. */
export function PosterCardSkeleton({ className }: { className?: string }) {
  return (
    <div aria-hidden="true" className={className}>
      <Skeleton className="aspect-[2/3] rounded-md" />
      <SkeletonText width="85%" className="mt-2 text-title-s" />
      <SkeletonText width="55%" className="text-caption" />
    </div>
  )
}

/** A shelf while it loads: its title's bar and a row of card skeletons. */
export function ShelfRowSkeleton() {
  return (
    <div aria-hidden="true" className="flex flex-col gap-3">
      <Skeleton className="h-6 w-2/5" />
      <div className="-mx-4 flex gap-3 overflow-hidden px-4">
        {[0, 1, 2, 3].map((n) => (
          <PosterCardSkeleton
            key={n}
            className="w-[7.25rem] shrink-0 min-[600px]:w-36"
          />
        ))}
      </div>
    </div>
  )
}
