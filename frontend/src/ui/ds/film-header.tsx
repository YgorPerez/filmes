import type { ReactNode } from 'react'
import { Icon } from './icons'
import { formatNota, Poster } from './poster'
import { Skeleton, SkeletonText } from './skeleton'

// The head of a film's page (#986), the screen the owner found "horrible"
// on the phone: one column at 390px with nothing side by side that does not
// fit. The poster beside the title block, the title condensed and large,
// the original title when it differs, a line of facts, then the two Notas
// as plain numbers with their source (the IMDb's and the one the app
// predicts for whoever looks). Under it, the actions in one row: one
// primary, the rest secondary. Then the synopsis, which reads at body size.

export type FilmHeaderFilm = {
  title: string
  originalTitle?: string | null
  /** "1994 · 2h 22 · Drama" */
  facts: string
  posterUrl?: string | null
  imdb?: number | null
  /** "2,9 mi votos" */
  imdbVotes?: string | null
  predicted?: number | null
  synopsis?: string | null
}

function Score({
  value,
  label,
  mark = false,
}: {
  value: number
  label: string
  mark?: boolean
}) {
  return (
    <div className="flex flex-col">
      <span
        className={
          mark
            ? 'inline-flex items-center gap-1 text-title-m text-mark-ink tabular-nums'
            : 'text-title-m tabular-nums'
        }
      >
        {mark && <Icon name="star" size={18} filled />}
        {formatNota(value)}
      </span>
      <span className="text-caption text-fg-2">{label}</span>
    </div>
  )
}

export function FilmHeader({
  film,
  actions,
  badge,
}: {
  film: FilmHeaderFilm
  /** The row of actions: one primary, the rest secondary. */
  actions?: ReactNode
  /** The age rating's seal, beside the facts. */
  badge?: ReactNode
}) {
  return (
    <header className="font-ui text-fg">
      <div className="flex gap-4">
        <Poster
          src={film.posterUrl}
          title={film.title}
          sizes="120px"
          priority
          className="w-[120px] shrink-0 min-[900px]:w-[180px]"
        />
        <div className="flex min-w-0 flex-1 flex-col">
          <h1 className="text-display text-balance font-stretch-condensed min-[900px]:text-display-wide">
            {film.title}
          </h1>
          {film.originalTitle && (
            <p className="mt-1 text-caption text-fg-2">{film.originalTitle}</p>
          )}
          <p className="mt-2 flex flex-wrap items-center gap-2 text-caption text-fg-2">
            {badge}
            <span>{film.facts}</span>
          </p>
          <div className="mt-auto flex gap-5 pt-3">
            {film.imdb != null && (
              <Score
                value={film.imdb}
                label={film.imdbVotes ? `IMDb · ${film.imdbVotes}` : 'IMDb'}
              />
            )}
            {film.predicted != null && (
              <Score value={film.predicted} label="pra você" mark />
            )}
          </div>
        </div>
      </div>
      {actions && <div className="mt-4 flex gap-2 *:flex-1">{actions}</div>}
      {film.synopsis && (
        <p className="mt-4 text-body-l text-pretty text-fg">{film.synopsis}</p>
      )}
    </header>
  )
}

export function FilmHeaderSkeleton() {
  return (
    <div aria-hidden="true">
      <div className="flex gap-4">
        <Skeleton className="aspect-[2/3] w-[120px] shrink-0 rounded-md" />
        <div className="flex-1">
          <SkeletonText width="90%" className="text-display" />
          <SkeletonText width="60%" className="text-display" />
          <SkeletonText width="70%" className="mt-2 text-caption" />
          <div className="mt-6 flex gap-5">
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
