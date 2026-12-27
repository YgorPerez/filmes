// "Estreias em outros países" on the phone (#3812), as the site's: closed, its
// dates read when it opens, by type of release and date or by country. The TV
// says Brazil's alone, in the header (title-header.tsx).
import { useCallback, useState } from 'react'
import { Text, View } from 'react-native'
import { CountryFlag } from './country-flag'
import {
  RELEASES,
  releaseSections,
  type FilmRelease,
  type ReleaseOrder,
} from './release-dates'
import { FoldRead } from './title-fold-read'
import { ToggleGroup, ToggleGroupItem } from './ui/toggle-group'
import { Text as Words } from './ui/text'

export type ReleasesClient = {
  foreignReleases(person: string, film: string): Promise<readonly FilmRelease[]>
}

export function ForeignReleases({
  client,
  person,
  film,
  open,
  turn,
}: {
  client: ReleasesClient
  person: string
  film: string
  open: boolean
  /** Opens it, or closes it. */
  turn: () => void
}) {
  const read = useCallback(
    () => client.foreignReleases(person, film),
    [client, person, film],
  )
  return (
    <FoldRead
      title={RELEASES.title}
      failed={RELEASES.failed}
      open={open}
      turn={turn}
      read={read}
    >
      {(releases) => <Lists releases={releases} />}
    </FoldRead>
  )
}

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
