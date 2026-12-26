import {
  RELEASES,
  releaseSections,
  type ForeignRelease,
  type ReleaseOrder,
} from '@filmes/finder/release-dates'
import { queryOptions, useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { readForeignReleases } from '#/content/film-page'
import { Button, PendingLine } from './ds/button'
import { FoldRow } from './ds/fold-row'
import { Segmented } from './ds/segmented'
import { usePageClient } from './my-taste-queries'

// "Estreias em outros países" (#3812), closed on the film's page: the dates load when it opens, by type of release and
// date, and a switch lays the same ones out by country. Brazil's are in the header (`film-head`).

export const releasesQuery = (film: string) =>
  queryOptions({
    queryKey: ['estreias', film],
    queryFn: () => readForeignReleases({ data: film }),
  })

export function FilmReleases({ film }: { film: string }) {
  const [opened, setOpened] = useState(false)
  const { data, isError, refetch } = useQuery(
    { ...releasesQuery(film), enabled: opened },
    usePageClient(),
  )
  return (
    <FoldRow summary={RELEASES.title} onOpen={() => setOpened(true)}>
      {data ? (
        <Releases releases={data} />
      ) : isError ? (
        <div role="alert" className="flex flex-col items-start gap-2">
          <p className="text-body-m">{RELEASES.failed}</p>
          <Button variant="secondary" onClick={() => void refetch()}>
            {RELEASES.again}
          </Button>
        </div>
      ) : (
        <p role="status" className="text-caption text-fg-2">
          <PendingLine label={RELEASES.loading} />
        </p>
      )}
    </FoldRow>
  )
}

function Releases({ releases }: { releases: readonly ForeignRelease[] }) {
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
            {rows.map(({ name, lines }) => (
              <li
                key={name + lines[0]}
                className="flex justify-between gap-4 border-b border-line py-2 text-body-m last:border-b-0"
              >
                <span className="min-w-0 break-words">{name}</span>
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
