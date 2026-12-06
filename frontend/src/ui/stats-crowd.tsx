import type { CrowdFilm, StatsCrowd } from '@filmes/engine'
import { Slip } from './kit/slip'
import { STATS } from './stats.copy'

// Her Notas against IMDb's (#621): the mean difference, the share above,
// and two strips, the films she rated most above IMDb and most below.

const filmName = (film: CrowdFilm) =>
  `${film.title}${film.year === null ? '' : ` (${film.year})`}`

function Strip({
  title,
  films,
}: {
  title: string
  films: ReadonlyArray<CrowdFilm>
}) {
  if (films.length === 0) return null
  return (
    <div className="flex min-w-0 flex-col gap-sm">
      <h3 className="font-display text-meta-strong text-ink">{title}</h3>
      <ol aria-label={title} className="flex flex-col gap-xs">
        {films.map((film) => (
          <li
            key={film.film}
            className="flex items-baseline justify-between gap-sm border-b border-dashed border-rule pb-xs"
          >
            <span className="min-w-0 truncate text-body text-ink">
              {filmName(film)}
            </span>
            <span className="shrink-0 text-meta text-ink-2 tabular-nums">
              {STATS.crowd.row(film.rating, film.imdb, film.difference)}
            </span>
          </li>
        ))}
      </ol>
    </div>
  )
}

export function CrowdSlip({ crowd }: { crowd: StatsCrowd }) {
  const copy = STATS.crowd
  if (crowd.mean === null || crowd.shareAbove === null) return null
  return (
    <Slip
      id="imdb"
      title={copy.title}
      lead={copy.lead(crowd.count, crowd.mean, crowd.shareAbove)}
    >
      <div className="grid gap-lg sm:grid-cols-2">
        <Strip title={copy.above} films={crowd.mostAbove} />
        <Strip title={copy.below} films={crowd.mostBelow} />
      </div>
    </Slip>
  )
}
