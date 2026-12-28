import {
  RELEASES,
  releaseCountries,
  releaseTimeline,
  type FilmRelease,
  type ReleaseDay,
} from '@filmes/finder/release-dates'
import { useId, useMemo, useState } from 'react'
import { CountryGrid } from './country-grid'
import { CountryFlag } from './ds/country-flag'
import { cx } from './ds/cx'
import { releasesQuery } from './film-releases-query'
import { SECTION_IDS } from './film-sections'
import { PreviewCard, PreviewSection } from './preview-section'

// "Estreias em outros países" (#3812, #4522), on the film's page: a timeline, a card per date, that opens the date's
// countries under it. "Ver tudo" has a grid of the countries, each with all its dates. The app's is
// `packages/finder/title-releases.tsx`.

const CARD = { width: 'w-52', height: 'h-40' }

export function FilmReleases({ film }: { film: string }) {
  const [open, setOpen] = useState<string>()
  const panel = useId()
  return (
    <PreviewSection
      id={SECTION_IDS.releases}
      words={RELEASES}
      query={releasesQuery(film)}
      card={CARD}
      sheet={(releases) => <Countries releases={releases} />}
      below={(releases) => {
        const day =
          open !== undefined &&
          releases &&
          releaseTimeline(releases).find(({ day: date }) => date === open)
        return day && <OpenDay id={panel} day={day} />
      }}
    >
      {(releases) =>
        releaseTimeline(releases).map((day) => {
          const shown = day.day === open
          return (
            <PreviewCard key={day.day}>
              <button
                type="button"
                aria-label={day.words}
                aria-expanded={shown}
                aria-controls={shown ? panel : undefined}
                onClick={() => setOpen(shown ? undefined : day.day)}
                className="group/day flex size-full cursor-pointer flex-col rounded-md text-left focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-fg"
              >
                <Day day={day} open={shown} />
              </button>
            </PreviewCard>
          )
        })
      }
    </PreviewSection>
  )
}

/** The year where it starts, the line with the date's mark, which is the word
 * "Brasil" where it opened here, and the date's own card. */
const Day = ({ day, open }: { day: ReleaseDay; open: boolean }) => (
  <>
    <span className="h-4.5 shrink-0 text-caption text-fg-2 tabular-nums">
      {day.year}
    </span>
    <span className="relative flex h-7 shrink-0 items-center">
      {/* To the next card's mark, over the space between the two. */}
      <span
        className={cx(
          'absolute top-1/2 left-0 border-t-2 border-line-strong',
          'w-[calc(100%+var(--spacing-group))] in-[li:last-child]:hidden',
          day.breaks && 'border-dashed',
        )}
      />
      {day.brazil ? (
        <span className="relative rounded-full bg-fg px-2 py-0.5 text-overline tracking-normal text-canvas">
          {RELEASES.brazil}
        </span>
      ) : (
        <span className="relative size-3 rounded-full border-2 border-line-strong bg-canvas" />
      )}
    </span>
    <span
      className={cx(
        'flex min-h-0 grow flex-col justify-between rounded-md border p-3',
        open
          ? 'border-brand bg-brand-tint'
          : 'border-line bg-raised group-hover/day:bg-sunken',
      )}
    >
      <span className="text-title-s tabular-nums">{day.day}</span>
      <span className="line-clamp-2 text-caption text-fg-2">{day.types}</span>
      <span className="flex items-center gap-1">
        {day.flags.map((code) => (
          <CountryFlag key={code} code={code} />
        ))}
        {day.more > 0 && (
          <span className="text-control-s tabular-nums">+{day.more}</span>
        )}
      </span>
    </span>
  </>
)

/** The countries of the date she chose, right under the timeline. */
function OpenDay({ id, day }: { id: string; day: ReleaseDay }) {
  const heading = useId()
  return (
    <section
      id={id}
      aria-labelledby={heading}
      className="rounded-md bg-sunken p-3"
    >
      <h3 id={heading} className="pb-2 text-title-s tabular-nums">
        {day.day}
      </h3>
      <ul className="grid grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] gap-x-4 gap-y-3">
        {day.countries.map(({ code, name, line }) => (
          <li key={code + line} className="flex min-w-0 gap-2">
            <CountryFlag code={code} />
            <span className="flex min-w-0 flex-col">
              <span className="text-body-m break-words">{name}</span>
              <span className="text-caption text-fg-2">{line}</span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  )
}

/** "Ver tudo": each country with all its dates. */
function Countries({ releases }: { releases: readonly FilmRelease[] }) {
  const countries = useMemo(() => releaseCountries(releases), [releases])
  return (
    <CountryGrid countries={countries}>
      {({ lines }) => (
        <ul className="flex flex-col gap-1 tabular-nums">
          {lines.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      )}
    </CountryGrid>
  )
}
