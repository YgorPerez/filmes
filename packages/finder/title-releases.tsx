// "Estreias em outros países" on the phone (#3812), as the site's: closed, its
// dates read when it opens, by type of release and date or by country. The TV
// says Brazil's alone, in the header (title-header.tsx).
import { useEffect, useState } from 'react'
import { Text, View } from 'react-native'
import { Choice, label } from './access'
import { readFailed } from './failure-report'
import { ListRow, RowGroup } from './page-parts'
import {
  RELEASES,
  releaseSections,
  type ForeignRelease,
  type ReleaseOrder,
} from './release-dates'
import { ToggleGroup, ToggleGroupItem } from './ui/toggle-group'
import { Text as Words } from './ui/text'

export type ReleasesClient = {
  foreignReleases(
    person: string,
    film: string,
  ): Promise<readonly ForeignRelease[]>
}

type Asked = { client: ReleasesClient; person: string; film: string }

export function ForeignReleases({
  open,
  turn,
  ...asked
}: Asked & {
  open: boolean
  /** Opens it, or closes it. */
  turn: () => void
}) {
  // Each try is a new read, from nothing.
  const [attempt, setAttempt] = useState(0)
  return (
    <View className="gap-3">
      <RowGroup>
        <ListRow title={RELEASES.title} expanded={open} onPress={turn} />
      </RowGroup>
      {open && (
        <Dates
          key={attempt}
          {...asked}
          again={() => setAttempt((n) => n + 1)}
        />
      )}
    </View>
  )
}

function Dates({ client, person, film, again }: Asked & { again: () => void }) {
  const [read, setRead] = useState<readonly ForeignRelease[] | 'failed'>()
  useEffect(() => {
    let active = true
    void client
      .foreignReleases(person, film)
      .catch(readFailed)
      .then(
        (releases) => active && setRead(releases),
        // `readFailed` said why.
        () => active && setRead('failed'),
      )
    return () => {
      active = false
    }
  }, [client, person, film])
  if (read === 'failed')
    return (
      <View accessibilityRole="alert" className="items-start gap-2">
        <Text className="text-body-m text-fg">{RELEASES.failed}</Text>
        <Choice onPress={again}>
          <Text className={label}>{RELEASES.again}</Text>
        </Choice>
      </View>
    )
  if (!read)
    return <Text className="text-body-m text-fg-2">{RELEASES.loading}</Text>
  return <Lists releases={read} />
}

function Lists({ releases }: { releases: readonly ForeignRelease[] }) {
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
          {rows.map(({ name, lines }) => (
            <View
              key={name + lines[0]}
              accessible
              className="flex-row justify-between gap-4 border-b border-line py-2"
            >
              <Text className="flex-1 text-body-m text-fg">{name}</Text>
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
