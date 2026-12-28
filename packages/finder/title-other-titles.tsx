// "Outros títulos" on the phone and the TV (#3815, #4523), as the site's
// `film-other-titles.tsx`: the first names the title has in other countries,
// each over a flag, and in "Ver tudo" a grid of the countries, each with its
// titles.
import { useMemo } from 'react'
import { Text, useWindowDimensions, View } from 'react-native'
import { cn } from './cn'
import { CountryFlag } from './country-flag'
import { CountryGrid } from './country-grid'
import {
  countriesLine,
  OTHER_TITLES,
  titleCountries,
  titleFlag,
  titleSize,
  type OtherTitle,
} from './other-titles'
import { PreviewCard, PreviewSection } from './preview-section'
import { FEW_CARDS } from './preview-words'

export type OtherTitlesClient = {
  otherTitles(person: string, film: string): Promise<readonly OtherTitle[]>
}

/** A flag's own shape, 3 by 2, and its ring's room; with a larger font, what
 * the longest title takes. */
function useTitleCard() {
  const { fontScale } = useWindowDimensions()
  return { width: 182 + 64 * fontScale, height: 26 + 140 * fontScale }
}

export const OtherTitles = ({
  client,
  person,
  film,
  television,
}: {
  client: OtherTitlesClient
  person: string
  film: string
  television: boolean
}) => (
  <PreviewSection
    name={`titles ${film}`}
    words={OTHER_TITLES}
    read={() => client.otherTitles(person, film)}
    card={useTitleCard()}
    television={television}
    sheet={(titles) => <Countries titles={titles} television={television} />}
  >
    {(titles) =>
      titles.slice(0, FEW_CARDS).map((other) => (
        <PreviewCard
          key={other.title}
          accessibilityLabel={`${other.title}, ${countriesLine(other)}`}
        >
          <TitleOverFlag other={other} />
        </PreviewCard>
      ))
    }
  </PreviewSection>
)

const SIZES = {
  short: { lines: 3, text: 'text-title-l leading-[33px]' },
  medium: { lines: 4, text: 'text-title-m leading-[25px]' },
  long: { lines: 6, text: 'text-title-s leading-[20px]' },
} as const

/** The words are on a plate of the theme's own ground, thick enough for them
 * to read at 4.5:1 on a white flag and on a black one. */
function TitleOverFlag({ other }: { other: OtherTitle }) {
  const { code, line } = titleFlag(other)
  const { lines, text } = SIZES[titleSize(other.title)]
  return (
    <View className="grow justify-end overflow-hidden rounded-md border border-line">
      <View className="absolute inset-0">
        <CountryFlag code={code} size="cover" />
      </View>
      {/* Each as wide as its words: a title in Arabic reads from the right,
          and starts where the others do. */}
      <View className="items-start bg-raised/85 px-3 py-2">
        {/* React Native has no way to tell TalkBack its language. The lines
            are apart for the scripts that are taller. */}
        <Text numberOfLines={lines} className={cn('text-fg', text)}>
          {other.title}
        </Text>
        <Text numberOfLines={1} className="text-caption text-fg">
          {line}
        </Text>
      </View>
    </View>
  )
}

/** "Ver tudo": each country with its titles, and who else uses them. */
function Countries({
  titles,
  television,
}: {
  titles: readonly OtherTitle[]
  television: boolean
}) {
  const countries = useMemo(() => titleCountries(titles), [titles])
  return (
    <CountryGrid countries={countries} television={television}>
      {(country) =>
        country.titles.map(({ title, also }) => (
          <View key={title} className="items-start">
            <Text className="text-title-s text-fg">{title}</Text>
            {also && <Text className="text-caption text-fg-2">{also}</Text>}
          </View>
        ))
      }
    </CountryGrid>
  )
}
