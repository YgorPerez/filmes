// "Estreias em outros países" on the phone and the TV (#3812, #4522), as the
// site's `film-releases.tsx`: a timeline, a card per date, that opens the
// date's countries under it. "Ver tudo" has a grid of the countries, each with
// all its dates.
import { useMemo, useState } from 'react'
import { Text, useWindowDimensions, View } from 'react-native'
import { cn } from './cn'
import { CountryFlag } from './country-flag'
import { CountryGrid } from './country-grid'
import { ReadingRow } from './page-parts'
import { PreviewCard, PreviewSection } from './preview-section'
import {
  RELEASES,
  releaseCountries,
  releaseTimeline,
  type FilmRelease,
  type ReleaseDay,
} from './release-dates'

export type ReleasesClient = {
  foreignReleases(person: string, film: string): Promise<readonly FilmRelease[]>
}

/** Its words at her phone's font size, and what does not grow with them. */
function useDayCard() {
  const { fontScale } = useWindowDimensions()
  return { width: 144 + 64 * fontScale, height: 78 + 90 * fontScale }
}

export function ForeignReleases({
  client,
  person,
  film,
  television,
}: {
  client: ReleasesClient
  person: string
  film: string
  television: boolean
}) {
  const [open, setOpen] = useState<string>()
  return (
    <PreviewSection
      name={`releases ${film}`}
      words={RELEASES}
      read={() => client.foreignReleases(person, film)}
      card={useDayCard()}
      television={television}
      sheet={(releases) => (
        <Countries releases={releases} television={television} />
      )}
      below={(releases) => {
        const day =
          open !== undefined &&
          releases &&
          releaseTimeline(releases).find(({ day: date }) => date === open)
        return day && <OpenDay day={day} television={television} />
      }}
    >
      {(releases) =>
        releaseTimeline(releases).map((day, at, days) => {
          const shown = day.day === open
          return (
            <PreviewCard
              key={day.day}
              accessibilityLabel={day.words}
              expanded={shown}
              onPress={() => setOpen(shown ? undefined : day.day)}
            >
              <Day day={day} open={shown} last={at === days.length - 1} />
            </PreviewCard>
          )
        })
      }
    </PreviewSection>
  )
}

/** The dashes of a long wait: Android draws no dashed line on one side. */
const DASHES = Array.from({ length: 40 }, (_, n) => n)

/** The year where it starts, the line with the date's mark, which is the word
 * "Brasil" where it opened here, and the date's own card. */
const Day = ({
  day,
  open,
  last,
}: {
  day: ReleaseDay
  open: boolean
  last: boolean
}) => (
  <View className="grow">
    <Text numberOfLines={1} className="text-caption text-fg-2">
      {day.year ?? '\u00a0'}
    </Text>
    <View className="justify-center py-1">
      {!last && (
        // To the next card's mark, over both cards' room for the ring and the
        // space between them.
        <View className="absolute right-[-24px] left-0 h-0.5 flex-row gap-1 overflow-hidden">
          {day.breaks ? (
            DASHES.map((n) => (
              <View key={n} className="h-0.5 w-1.5 bg-line-strong" />
            ))
          ) : (
            <View className="grow bg-line-strong" />
          )}
        </View>
      )}
      <View
        className={cn(
          'self-start rounded-full',
          day.brazil
            ? 'bg-fg px-2'
            : 'size-3 border-2 border-line-strong bg-canvas',
        )}
        style={day.brazil ? undefined : { position: 'absolute' }}
      >
        {day.brazil && (
          <Text className="text-caption text-canvas">{RELEASES.brazil}</Text>
        )}
      </View>
      {/* The line is as tall on every date. */}
      {!day.brazil && <Text className="text-caption">{'\u00a0'}</Text>}
    </View>
    <View
      className={cn(
        'grow justify-between gap-1 rounded-md border p-3',
        open ? 'border-brand bg-brand-tint' : 'border-line bg-raised',
      )}
    >
      <Text numberOfLines={1} className="text-title-s text-fg">
        {day.day}
      </Text>
      <Text numberOfLines={2} className="text-caption text-fg-2">
        {day.types}
      </Text>
      <View className="flex-row items-center gap-1">
        {day.flags.map((code) => (
          <CountryFlag key={code} code={code} />
        ))}
        {day.more > 0 && (
          <Text className="text-control-s text-fg">+{day.more}</Text>
        )}
      </View>
    </View>
  </View>
)

/** The countries of the date she chose, right under the timeline: each one a
 * stop of the remote, so that a long day scrolls. */
const OpenDay = ({
  day,
  television,
}: {
  day: ReleaseDay
  television: boolean
}) => (
  <View className="gap-1 rounded-md bg-sunken p-3">
    <Text accessibilityRole="header" className="text-title-s text-fg">
      {day.day}
    </Text>
    <View className="flex-row flex-wrap gap-y-1">
      {day.countries.map(({ code, name, line }) => (
        <View key={code + line} className={television ? 'w-1/4' : 'w-1/2'}>
          <ReadingRow
            television={television}
            className="ml-[-3px] flex-row gap-2"
          >
            <CountryFlag code={code} />
            <View className="flex-1">
              <Text className="text-body-m text-fg">{name}</Text>
              <Text className="text-caption text-fg-2">{line}</Text>
            </View>
          </ReadingRow>
        </View>
      ))}
    </View>
  </View>
)

/** "Ver tudo": each country with all its dates. */
function Countries({
  releases,
  television,
}: {
  releases: readonly FilmRelease[]
  television: boolean
}) {
  const countries = useMemo(() => releaseCountries(releases), [releases])
  return (
    <CountryGrid countries={countries} television={television}>
      {({ lines }) =>
        lines.map((line) => (
          <Text key={line} className="text-body-m text-fg">
            {line}
          </Text>
        ))
      }
    </CountryGrid>
  )
}
