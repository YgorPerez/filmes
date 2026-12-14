import { AppLink } from '#/ui/app-link'
import type { ReactNode } from 'react'
import { cx } from './cx'
import { Icon } from './icons'
import { Poster } from './poster'
import { formatNota } from './nota'
import { Skeleton, SkeletonText } from './skeleton'

// The film row (#986): a film in a list (a search result, the Diário, a
// Sessão's films, a friend's activity). A small poster, the title, a line of
// facts and, when there is one, a line that says why (the engine's words,
// never rewritten here). The end holds one thing: the Nota prevista, an
// action, or the chevron that says the row opens a page.

export function FilmRow({
  title,
  facts,
  reason,
  posterUrl,
  predicted,
  href,
  end,
}: {
  title: string
  /** "1994 · Frank Darabont · 2h 22" */
  facts?: string
  /** One line from the engine, as it wrote it. */
  reason?: string
  posterUrl?: string | null
  predicted?: number | null
  href?: string
  /** An action at the end, in place of the chevron. */
  end?: ReactNode
}) {
  const body = (
    <RowBody
      title={title}
      facts={facts}
      reason={reason}
      posterUrl={posterUrl}
      predicted={predicted}
    />
  )
  const row = 'flex min-h-[100px] items-start gap-3 py-2.5 font-ui text-fg'
  if (href === undefined)
    return (
      <div className={row}>
        {body}
        {end && <div className="shrink-0 self-center">{end}</div>}
      </div>
    )
  return (
    <div className={row}>
      <AppLink
        href={href}
        className="flex min-w-0 flex-1 items-start gap-3 rounded-sm text-fg no-underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink"
      >
        {body}
        {end === undefined && (
          <Icon
            name="chevronRight"
            size={20}
            className="shrink-0 self-center text-fg-2"
          />
        )}
      </AppLink>
      {end && <div className="shrink-0 self-center">{end}</div>}
    </div>
  )
}

/** The poster, the title, its facts and why, and the Nota prevista. */
function RowBody({
  title,
  facts,
  reason,
  posterUrl,
  predicted,
}: {
  title: string
  facts?: string
  reason?: string
  posterUrl?: string | null
  predicted?: number | null
}) {
  return (
    <>
      <Poster
        src={posterUrl}
        title={title}
        sizes="56px"
        className="w-14 shrink-0 rounded-sm"
      />
      <div className="min-w-0 flex-1">
        <p className="line-clamp-2 text-title-s font-stretch-semi-condensed">
          {title}
        </p>
        {facts && (
          <p className="mt-0.5 truncate text-caption text-fg-2">{facts}</p>
        )}
        {reason && (
          <p className="mt-1 line-clamp-2 text-body-m text-fg-2">{reason}</p>
        )}
      </div>
      {predicted != null && (
        <span className="inline-flex shrink-0 items-center gap-0.5 self-center text-control-s text-mark-ink tabular-nums">
          <Icon name="star" size={14} filled />
          {formatNota(predicted)}
          <span className="sr-only"> previsto para você</span>
        </span>
      )}
    </>
  )
}

export function FilmRowSkeleton({ reason = false }: { reason?: boolean }) {
  return (
    <div aria-hidden="true" className={cx('flex items-start gap-3 py-2.5')}>
      <Skeleton className="aspect-[2/3] w-14 shrink-0 rounded-sm" />
      <div className="flex-1">
        <SkeletonText width="70%" className="text-title-s" />
        <SkeletonText width="45%" className="text-caption" />
        {reason && <SkeletonText width="90%" className="mt-1 text-body-m" />}
      </div>
    </div>
  )
}
