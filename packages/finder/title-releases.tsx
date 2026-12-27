// "Estreias em outros países" on the phone (#3812), as the site's: a rail of the
// first ones, and all of them in the sheet of "Ver tudo", by type of release
// and date or by country. The TV says Brazil's alone, in the header
// (title-header.tsx).
import { useState } from 'react'
import { Text, View } from 'react-native'
import { CountryFlag } from './country-flag'
import {
  PreviewCard,
  PreviewSection,
  TextCard,
  useTextCard,
} from './preview-section'
import { FEW_CARDS } from './preview-words'
import {
  RELEASES,
  releaseLine,
  releasesAbroad,
  releaseSections,
  type FilmRelease,
  type ReleaseOrder,
} from './release-dates'
import { ToggleGroup, ToggleGroupItem } from './ui/toggle-group'
import { Text as Words } from './ui/text'

export type ReleasesClient = {
  foreignReleases(person: string, film: string): Promise<readonly FilmRelease[]>
}

export const ForeignReleases = ({
  client,
  person,
  film,
}: {
  client: ReleasesClient
  person: string
  film: string
}) => (
  <PreviewSection
    name={`releases ${film}`}
    words={RELEASES}
    read={() => client.foreignReleases(person, film)}
    card={useTextCard()}
    television={false}
    sheet={(releases) => <Lists releases={releases} />}
  >
    {(releases) =>
      releasesAbroad(releases)
        .slice(0, FEW_CARDS)
        .map((release) => {
          const { country, type, date } = release
          const line = releaseLine(release)
          return (
            <PreviewCard
              key={country + type + date}
              accessibilityLabel={`${country}, ${line}`}
            >
              <TextCard name={country} detail={line} />
            </PreviewCard>
          )
        })
    }
  </PreviewSection>
)

function Lists({ releases }: { releases: readonly FilmRelease[] }) {
  const [order, setOrder] = useState<ReleaseOrder>('date')
  return (
    <>
      <ToggleGroup
        type="single"
        size="segment"
        aria-label={RELEASES.order}
        value={order}
        // Pressing the one that is on leaves it on.
        onValueChange={(value) => value && setOrder(value as ReleaseOrder)}
      >
        {RELEASES.orders.map(({ value, label: words }) => (
          <ToggleGroupItem key={value} value={value}>
            <Words className="text-center">{words}</Words>
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      {releaseSections(releases, order).map(({ title, rows }) => (
        <View key={title ?? order}>
          {title && (
            <Text accessibilityRole="header" className="text-title-s text-fg">
              {title}
            </Text>
          )}
          {rows.map(({ code, name, lines }) => (
            <View
              key={name + lines[0]}
              accessible
              className="flex-row justify-between gap-4 border-b border-line py-2"
            >
              <View className="flex-1 flex-row gap-2">
                <CountryFlag code={code} />
                <Text className="flex-1 text-body-m text-fg">{name}</Text>
              </View>
              <View className="items-end">
                {lines.map((line) => (
                  <Text key={line} className="text-body-m text-fg-2">
                    {line}
                  </Text>
                ))}
              </View>
            </View>
          ))}
        </View>
      ))}
    </>
  )
}
