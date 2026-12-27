import {
  RELEASES,
  releaseSections,
  type FilmRelease,
  type ReleaseOrder,
} from '@filmes/finder/release-dates'
import { useState } from 'react'
import { CountryFlag } from './ds/country-flag'
import { Segmented } from './ds/segmented'
import { FoldRead } from './film-fold-read'
import { releasesQuery } from './film-releases-query'

// "Estreias em outros países" (#3812), closed on the film's page: the dates load when it opens, by type of release and
// date, and a switch lays the same ones out by country. Brazil's are in the header (`film-head`).

export const FilmReleases = ({ film }: { film: string }) => (
  <FoldRead
    title={RELEASES.title}
    failed={RELEASES.failed}
    query={releasesQuery(film)}
  >
    {(releases) => <Releases releases={releases} />}
  </FoldRead>
)

function Releases({ releases }: { releases: readonly FilmRelease[] }) {
  const [order, setOrder] = useState<ReleaseOrder>('date')
  return (
    <>
      <Segmented
        label={RELEASES.order}
        options={RELEASES.orders}
        value={order}
        onChange={setOrder}
      />
      {releaseSections(releases, order).map(({ title, rows }) => (
        <section key={title ?? order} aria-label={title ?? RELEASES.title}>
          {title && <h3 className="pt-2 text-title-s">{title}</h3>}
          <ul>
            {rows.map(({ code, name, lines }) => (
              <li
                key={name + lines[0]}
                className="flex justify-between gap-4 border-b border-line py-2 text-body-m last:border-b-0"
              >
                <span className="flex min-w-0 gap-2">
                  <CountryFlag code={code} />
                  <span className="min-w-0 break-words">{name}</span>
                </span>
                <span className="flex shrink-0 flex-col text-right text-fg-2 tabular-nums">
                  {lines.map((line) => (
                    <span key={line}>{line}</span>
                  ))}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </>
  )
}
