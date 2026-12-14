import { AppLink } from '#/ui/app-link'
import type { ReactNode } from 'react'
import { cx } from './cx'
import { Poster } from './poster'
import { formatConfidence, formatNota } from './nota'
import { Skeleton, SkeletonText } from './skeleton'

// The head of a film's page (#986), the screen the owner found "horrible"
// on the phone: one column at 390px with nothing side by side that does not
// fit. The poster beside the title block, the title condensed and large,
// the original title when it differs, a line of facts, then the two Notas
// as plain numbers with their source (the IMDb's and the one the app
// predicts for whoever looks, "previsto", in amber with no star, #1422).
// Under it, the actions in one row: one primary, the rest secondary.
// Then the synopsis, which reads at body size.
//
// With a backdrop (#990), the still runs edge to edge behind the top and
// fades into the room: the one tone transition DESIGN.md allows (The No
// Shadow Rule). The poster and the title sit on its faded foot, so the
// title always reads on the room's own tone. The header bleeds past its
// parent's 16px gutter (`bleed`) for that. Its sizes follow its own box
// (a container query), so the desktop's side sheet keeps the phone's.

type FilmHeaderFilm = {
  title: string
  originalTitle?: string | null
  /** "1994 · 2h 22 · Drama" */
  facts: string
  posterUrl?: string | null
  /** A wide still from the film, behind the head. */
  backdropUrl?: string | null
  imdb?: number | null
  /** "2,9 mi votos" */
  imdbVotes?: string | null
  /** The IMDb's page, which the IMDb's Nota opens. */
  imdbHref?: string | null
  predicted?: number | null
  /** How sure the Nota prevista is, 0 to 1 (#1702). */
  predictedConfidence?: number | null
  synopsis?: string | null
  /** The synopsis' language when it is not Portuguese. */
  synopsisLang?: string
}

function Score({
  value,
  label,
  mark = false,
  href,
  srLabel,
}: {
  value: number
  label: string
  mark?: boolean
  href?: string | null
  /** What a screen reader hears after the number. */
  srLabel?: string
}) {
  const body = (
    <>
      <span
        className={
          mark
            ? 'text-title-m text-mark-ink tabular-nums'
            : 'text-title-m tabular-nums'
        }
      >
        {formatNota(value)}
        {srLabel && <span className="sr-only"> {srLabel}</span>}
      </span>
      <span className="text-caption text-fg-2">{label}</span>
    </>
  )
  if (!href) return <div className="flex flex-col">{body}</div>
  return (
    <AppLink
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="-m-1 flex min-h-11 flex-col rounded-sm p-1 text-fg no-underline hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink"
    >
      {body}
    </AppLink>
  )
}

/** The still behind the head, fading into the room. */
function Backdrop({ src }: { src: string }) {
  return (
    <div
      aria-hidden="true"
      data-testid="film-backdrop"
      className="absolute inset-x-0 top-0 -z-10 aspect-video max-h-80 overflow-hidden"
      style={{
        maskImage:
          'linear-gradient(to bottom, var(--color-fg) 25%, transparent 72%)',
        WebkitMaskImage:
          'linear-gradient(to bottom, var(--color-fg) 25%, transparent 72%)',
      }}
    >
      <img
        src={src}
        alt=""
        decoding="async"
        fetchPriority="high"
        className="size-full object-cover opacity-80"
      />
    </div>
  )
}

/** IMDb's note and the Nota prevista, when there is either. */
function Scores({ film }: { film: FilmHeaderFilm }) {
  if (film.imdb == null && film.predicted == null) return null
  return (
    <div className="flex gap-5 pt-3">
      {film.imdb != null && (
        <Score
          value={film.imdb}
          label={film.imdbVotes ? `IMDb · ${film.imdbVotes}` : 'IMDb'}
          href={film.imdbHref}
        />
      )}
      {film.predicted != null && (
        <Score
          value={film.predicted}
          label={
            film.predictedConfidence == null
              ? 'previsto'
              : `previsto · ${formatConfidence(film.predictedConfidence)}`
          }
          srLabel={
            film.predictedConfidence == null
              ? 'previsto para você'
              : `previsto para você, ${formatConfidence(film.predictedConfidence)} de confiança`
          }
          mark
        />
      )}
    </div>
  )
}

type FilmHeaderProps = {
  film: FilmHeaderFilm
  /** The row of actions: one primary, the rest secondary. */
  actions?: ReactNode
  /** The age rating's seal, beside the facts. */
  badge?: ReactNode
  /** The title's heading: `h1` on a page, `h2` inside a sheet. */
  as?: 'h1' | 'h2'
  /** Run the backdrop past the parent's 16px gutter. */
  bleed?: boolean
  className?: string
}

export function FilmHeader({
  film,
  actions,
  badge,
  as: Heading = 'h1',
  bleed = false,
  className,
}: FilmHeaderProps) {
  const backdrop = film.backdropUrl ?? null
  return (
    <header
      className={cx(
        '@container relative isolate font-ui text-fg',
        bleed && '-mx-4 px-4',
        backdrop !== null && 'pt-28 @min-[35rem]:pt-44',
        className,
      )}
    >
      {backdrop !== null && <Backdrop src={backdrop} />}
      <div className="flex gap-4">
        <Poster
          src={film.posterUrl}
          title={film.title}
          sizes="(min-width: 900px) 180px, 120px"
          priority
          className="w-30 shrink-0 self-end border border-line @min-[40rem]:w-45"
        />
        <div className="flex min-w-0 flex-1 flex-col justify-end">
          <Heading className="text-display text-balance break-words font-stretch-condensed @min-[40rem]:text-display-wide">
            {film.title}
          </Heading>
          {film.originalTitle && (
            <p className="mt-1 text-caption text-fg-2">{film.originalTitle}</p>
          )}
          <p className="mt-2 flex flex-wrap items-center gap-2 text-caption text-fg-2 tabular-nums">
            <span>{film.facts}</span>
            {badge}
          </p>
          <Scores film={film} />
        </div>
      </div>
      {actions && <div className="mt-4 flex gap-2 *:flex-1">{actions}</div>}
      {film.synopsis && (
        <p
          lang={film.synopsisLang}
          className="mt-4 max-w-[65ch] text-body-l text-pretty text-fg"
        >
          {film.synopsis}
        </p>
      )}
    </header>
  )
}

export function FilmHeaderSkeleton() {
  return (
    <div aria-hidden="true" className="@container">
      <div className="flex gap-4">
        <Skeleton className="aspect-[2/3] w-30 shrink-0 rounded-md @min-[40rem]:w-45" />
        <div className="flex flex-1 flex-col justify-end">
          <SkeletonText width="90%" className="text-display" />
          <SkeletonText width="60%" className="text-display" />
          <SkeletonText width="70%" className="mt-2 text-caption" />
          <div className="mt-3 flex gap-5">
            <Skeleton className="h-10 w-16" />
            <Skeleton className="h-10 w-16" />
          </div>
        </div>
      </div>
      <div className="mt-4 flex gap-2">
        <Skeleton className="h-11 flex-1 rounded-md" />
        <Skeleton className="h-11 flex-1 rounded-md" />
      </div>
      <SkeletonText width="100%" className="mt-4 text-body-l" />
      <SkeletonText width="95%" className="text-body-l" />
      <SkeletonText width="60%" className="text-body-l" />
    </div>
  )
}
