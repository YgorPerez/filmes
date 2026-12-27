import {
  countriesLine,
  OTHER_TITLES,
  type OtherTitle,
  titleCountries,
  titleFlag,
  titleSize,
} from '@filmes/finder/other-titles'
import { FEW_CARDS } from '@filmes/finder/preview-words'
import { useMemo } from 'react'
import { CountryGrid } from './country-grid'
import { CountryFlag } from './ds/country-flag'
import { cx } from './ds/cx'
import { SECTION_IDS } from './film-sections'
import { otherTitlesQuery } from './other-titles-query'
import { PreviewCard, PreviewSection } from './preview-section'

// "Outros títulos" (#3815, #4523), on the page of a film or a series: the first names it has in other countries, each
// over a flag, and in "Ver tudo" a grid of the countries, each with its titles. The app's is
// `packages/finder/title-other-titles.tsx`.

/** A flag's own shape, 3 by 2. */
const CARD = { width: 'w-60', height: 'h-40' }

export const FilmOtherTitles = ({ film }: { film: string }) => (
  <PreviewSection
    id={SECTION_IDS.titles}
    words={OTHER_TITLES}
    query={otherTitlesQuery(film)}
    card={CARD}
    sheet={(titles) => <Countries titles={titles} />}
  >
    {(titles) =>
      titles.slice(0, FEW_CARDS).map((other) => (
        <PreviewCard key={other.title}>
          <TitleOverFlag other={other} />
        </PreviewCard>
      ))
    }
  </PreviewSection>
)

const SIZES = {
  short: 'line-clamp-3 text-title-l font-stretch-semi-condensed',
  medium: 'line-clamp-4 text-title-m',
  long: 'line-clamp-6 text-title-s',
} as const

/** The words are on a plate of the theme's own ground, thick enough for them
 * to read at 4.5:1 on a white flag and on a black one. */
function TitleOverFlag({ other }: { other: OtherTitle }) {
  const { code, line } = titleFlag(other)
  return (
    <div className="relative flex h-full flex-col justify-end overflow-hidden rounded-md border border-line">
      <div className="absolute inset-0">
        <CountryFlag code={code} size="cover" />
      </div>
      <div className="relative flex flex-col items-start bg-raised/85 px-3 py-2">
        {/* `bdi`: a title in Arabic reads from the right, and starts where the
            others do. The lines are apart, with room around them, for the
            scripts and the fallback fonts that are taller: the clamp cuts
            what is out of the box. */}
        <bdi
          lang={other.language ?? undefined}
          className={cx(
            'max-w-full py-0.5 leading-tight break-words',
            SIZES[titleSize(other.title)],
          )}
        >
          {other.title}
        </bdi>
        <span aria-hidden className="max-w-full truncate text-caption">
          {line}
        </span>
        <span className="sr-only">{countriesLine(other)}</span>
      </div>
    </div>
  )
}

/** "Ver tudo": each country with its titles, and who else uses them. */
function Countries({ titles }: { titles: readonly OtherTitle[] }) {
  const countries = useMemo(() => titleCountries(titles), [titles])
  return (
    <CountryGrid countries={countries}>
      {(country) => (
        <ul className="flex flex-col gap-2">
          {country.titles.map(({ title, language, also }) => (
            <li key={title} className="break-words">
              <bdi lang={language ?? undefined} className="text-title-s">
                {title}
              </bdi>
              {also && <p className="text-caption text-fg-2">{also}</p>}
            </li>
          ))}
        </ul>
      )}
    </CountryGrid>
  )
}
