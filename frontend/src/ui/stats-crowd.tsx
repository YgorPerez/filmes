import { AppLink } from '#/ui/app-link'
import { filmPath } from '#/content/releases-address'
import type { CrowdFilm, StatsCrowd } from '@filmes/engine'
import { Panel } from './ds/panel'
import { PREVIEW, ShowAll } from './stats-ranking'
import { STATS } from './stats.copy'

// Her Notas against IMDb's (#621): the mean difference, the share above,
// and two strips, the films she rated most above IMDb and most below,
// each its first five and the rest folded (#1362).

const filmName = (film: CrowdFilm) =>
  `${film.title}${film.year === null ? '' : ` (${film.year})`}`

function FilmRows({
  caption,
  films,
  start,
}: {
  caption: string
  films: ReadonlyArray<CrowdFilm>
  start?: number
}) {
  return (
    <ol aria-label={caption} start={start} className="flex flex-col gap-xs">
      {films.map((film) => (
        <li
          key={film.film}
          className="flex items-baseline justify-between gap-sm border-b border-rule pb-xs"
        >
          <AppLink
            href={filmPath(film.film)}
            className="min-w-0 wrap-anywhere text-body text-ink underline"
          >
            {filmName(film)}
          </AppLink>
          <span className="shrink-0 text-meta text-ink-2 tabular-nums">
            {STATS.crowd.row(film.rating, film.imdb, film.difference)}
          </span>
        </li>
      ))}
    </ol>
  )
}

/** Her first five films of a side, the rest folded (#1362). */
function Strip({
  title,
  films,
}: {
  title: string
  films: ReadonlyArray<CrowdFilm>
}) {
  if (films.length === 0) return null
  const rest = films.slice(PREVIEW)
  return (
    <div className="flex min-w-0 flex-col gap-sm">
      <h3 className="font-display text-meta-strong text-ink">{title}</h3>
      <FilmRows caption={title} films={films.slice(0, PREVIEW)} />
      {rest.length > 0 && (
        <ShowAll count={films.length}>
          <FilmRows
            caption={STATS.restCaption(title)}
            films={rest}
            start={PREVIEW + 1}
          />
        </ShowAll>
      )}
    </div>
  )
}

export function CrowdSlip({
  crowd,
  who,
}: {
  crowd: StatsCrowd
  /** Whose Notas, by name; null is the one looking (#1428). */
  who: string | null
}) {
  const copy = STATS.crowd
  if (crowd.mean === null || crowd.shareAbove === null) return null
  return (
    <Panel
      id="imdb"
      title={copy.title}
      lead={copy.lead(who, crowd.mean, crowd.shareAbove)}
    >
      <div className="grid gap-lg sm:grid-cols-2">
        <Strip title={copy.above} films={crowd.mostAbove} />
        <Strip title={copy.below} films={crowd.mostBelow} />
      </div>
    </Panel>
  )
}
