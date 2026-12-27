import { FEW_CARDS } from '@filmes/finder/preview-words'
import {
  RELEASES,
  releaseLine,
  releasesAbroad,
  releaseSections,
  type FilmRelease,
  type ReleaseOrder,
} from '@filmes/finder/release-dates'
import { useState } from 'react'
import { CountryFlag } from './ds/country-flag'
import { Segmented } from './ds/segmented'
import { releasesQuery } from './film-releases-query'
import { SECTION_IDS } from './film-sections'
import {
  PreviewCard,
  PreviewSection,
  TEXT_CARD,
  TextCard,
} from './preview-section'

// "Estreias em outros países" (#3812), on the film's page: a rail of the first ones, and in the sheet of "Ver tudo" all
// of them by type of release and date, or by country. Brazil's are in the header (`film-head`).

export const FilmReleases = ({ film }: { film: string }) => (
  <PreviewSection
    id={SECTION_IDS.releases}
    words={RELEASES}
    query={releasesQuery(film)}
    card={TEXT_CARD}
    sheet={(releases) => <Releases releases={releases} />}
  >
    {(releases) =>
      releasesAbroad(releases)
        .slice(0, FEW_CARDS)
        .map((release) => (
          <PreviewCard key={release.country + release.type + release.date}>
            <TextCard name={release.country} detail={releaseLine(release)} />
          </PreviewCard>
        ))
    }
  </PreviewSection>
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
