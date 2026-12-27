import {
  countriesLine,
  OTHER_TITLES,
  type OtherTitle,
} from '@filmes/finder/other-titles'
import { FEW_CARDS } from '@filmes/finder/preview-words'
import { SECTION_IDS } from './film-sections'
import { otherTitlesQuery } from './other-titles-query'
import {
  PreviewCard,
  PreviewSection,
  TEXT_CARD,
  TextCard,
} from './preview-section'

/** "Outros títulos" (#3815), on the page of a film or a series: a rail of the
 * first names it has in other countries, and all of them in the sheet. */
export const FilmOtherTitles = ({ film }: { film: string }) => (
  <PreviewSection
    id={SECTION_IDS.titles}
    words={OTHER_TITLES}
    query={otherTitlesQuery(film)}
    card={TEXT_CARD}
    sheet={(titles) => <Titles titles={titles} />}
  >
    {(titles) =>
      titles.slice(0, FEW_CARDS).map((other) => (
        <PreviewCard key={other.title}>
          <TextCard
            name={other.title}
            lang={other.language ?? undefined}
            detail={countriesLine(other)}
          />
        </PreviewCard>
      ))
    }
  </PreviewSection>
)

/** Each name over the countries that use it. */
const Titles = ({ titles }: { titles: readonly OtherTitle[] }) => (
  <ul>
    {titles.map((other) => (
      <li
        key={other.title}
        className="border-b border-line py-2 break-words last:border-b-0"
      >
        {/* `bdi`: a title in Arabic reads from the right, and starts where the
            others do. */}
        <bdi lang={other.language ?? undefined} className="text-body-m">
          {other.title}
        </bdi>
        <p className="text-caption text-fg-2">{countriesLine(other)}</p>
      </li>
    ))}
  </ul>
)
