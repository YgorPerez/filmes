// The parts of a page about several Pessoas, or of a year's story, on the phone and the TV (#3196, spec #3166, D26), as
// the site's `stats-parts.tsx`: what is on it, its order and its words come from `stats-parts.ts`, and the charts, the
// posters and the tap are the ones of the Estatísticas.
import { View } from 'react-native'
import { cn } from './cn'
import { Chevron } from './mark-glyph'
import { ReadingRow, SectionTitle } from './page-parts'
import { PersonMark, personFill } from './person-mark'
import { Behind, SeeAll, Small } from './stats-behind'
import { STATS_PAGE, type StatsPerson } from './stats-page'
import type { StatsLine, StatsPart, StatsPartsPage } from './stats-parts'
import { usePick, useStatsPlace } from './stats-place'
import { Chart, Counts, Time } from './stats-sections'
import { Button } from './ui/button'
import { Text } from './ui/text'

/** A page of parts, whole. */
export function PartsPage({ page }: { page: StatsPartsPage }) {
  const { hero, counts, note, people, parts } = page
  return (
    <View className="gap-section">
      <View className="gap-2">
        {hero && <Time time={hero} of={hero.of} caption={hero.caption} />}
        <Counts part="counts" label={STATS_PAGE.counts} counts={counts} />
        {note !== null && <Small>{note}</Small>}
        {people.length > 0 && <People people={people} />}
      </View>
      <Parts parts={parts} />
    </View>
  )
}

/** Whose page it is: each colour with its name. */
function People({ people }: { people: readonly StatsPerson[] }) {
  return (
    <View className="flex-row flex-wrap gap-x-4 gap-y-1.5 pt-1">
      {people.map((person) => (
        <View key={person.key} className="flex-row items-center gap-1.5">
          <PersonMark person={person} />
          <Text>{person.name}</Text>
        </View>
      ))}
    </View>
  )
}

export function Parts({ parts }: { parts: readonly StatsPart[] }) {
  return parts.map((part) =>
    part.part === 'chart' ? (
      <Chart key={part.id} part={part.id} chart={part.chart} />
    ) : (
      <Section key={part.id} part={part} />
    ),
  )
}

function Section({ part }: { part: Exclude<StatsPart, { part: 'chart' }> }) {
  const head = (
    <View className="gap-1">
      <SectionTitle>{part.title}</SectionTitle>
      {part.lead !== null && <Small>{part.lead}</Small>}
    </View>
  )
  // Nothing here to stand on: the remote stops on the words.
  if (part.part === 'words') return <ReadingRow>{head}</ReadingRow>
  if (part.part === 'lines')
    return (
      <View className="gap-3">
        <View className="flex-row items-center justify-between gap-3">
          <View className="flex-1">{head}</View>
          <EachWhole part={part} />
        </View>
        <Lines part={part} />
        {part.note !== null && <Small>{part.note}</Small>}
      </View>
    )
  // A row whose title does not say it all has its own name.
  return part.caption === part.title ? (
    <Behind of={part.of} caption={part.caption} head={head} />
  ) : (
    <View className="gap-1">
      {head}
      <Behind of={part.of} caption={part.caption} />
    </View>
  )
}

/** "Ver todos" of lines that are the first of each Pessoa's list. */
function EachWhole({
  part: { id, title, all = [] },
}: {
  part: Extract<StatsPart, { part: 'lines' }>
}) {
  const { visit } = useStatsPlace()
  if (all.length === 0) return null
  return (
    <SeeAll
      name={`each/${id}`}
      of={title}
      onPress={(name) => visit.enter({ list: 'each', title, all }, name)}
    />
  )
}

/** Lines with their bars: the first that opens titles is open. */
function Lines({
  part: { id, caption, lines },
}: {
  part: Extract<StatsPart, { part: 'lines' }>
}) {
  const { tv } = useStatsPlace()
  const [picked, pick] = usePick(id)
  const opens = lines.filter(({ behind }) => behind.length > 0)
  const open = picked ?? opens[0]?.id
  return (
    <View role="group" accessibilityLabel={caption} className="gap-2">
      {lines.map((line) => {
        const on = line.id === open
        return (
          <View key={line.id} className="gap-1">
            {line.behind.length === 0 ? (
              <ReadingRow
                accessibilityLabel={line.caption}
                className="min-h-14 justify-center py-2"
              >
                <LineWords line={line} on={false} arrow={opens.length > 0} />
              </ReadingRow>
            ) : (
              <Button
                size="row"
                focusable
                accessibilityLabel={line.caption}
                accessibilityState={{ expanded: on }}
                onPress={() => pick(on ? '' : line.id)}
              >
                <LineWords line={line} on={on} arrow />
              </Button>
            )}
            {on &&
              line.behind.map((one) => (
                <Behind
                  key={one.of}
                  of={one.of}
                  caption={one.caption}
                  shown={line.behind.length === 1 ? null : one.caption}
                  wait={tv}
                />
              ))}
          </View>
        )
      })}
    </View>
  )
}

/** A line's marks, name, value and bars; its name says them all to a screen
 * reader. */
function LineWords({
  line: { people, name, value, bars, behind },
  on,
  arrow,
}: {
  line: StatsLine
  on: boolean
  /** Keeps the arrow's place, on a line that opens nothing among others. */
  arrow: boolean
}) {
  return (
    <View
      className="flex-row items-center gap-3"
      importantForAccessibility="no-hide-descendants"
    >
      {people.length > 0 && (
        <View className="flex-row gap-0.5">
          {people.map((person) => (
            <PersonMark key={person.key} person={person} />
          ))}
        </View>
      )}
      <View className="flex-1 gap-1.5">
        <View className="flex-row flex-wrap items-baseline justify-between gap-x-3">
          <Text className={cn('shrink', on && 'font-strong')}>{name}</Text>
          {value !== null && <Small>{value}</Small>}
        </View>
        {bars.map((bar, i) => (
          <LineBar key={bar.person?.key ?? i} bar={bar} on={on} />
        ))}
      </View>
      {arrow &&
        (behind.length > 0 ? (
          <Chevron to={on ? 'up' : 'down'} />
        ) : (
          <View className="size-5" />
        ))}
    </View>
  )
}

function LineBar({
  bar: { person, share, said },
  on,
}: {
  bar: StatsLine['bars'][number]
  on: boolean
}) {
  return (
    <View className="flex-row items-center gap-2">
      {said !== null && person && <PersonMark person={person} />}
      <View className="h-1.5 flex-1 overflow-hidden rounded-full bg-line">
        <View
          className={cn(
            'h-full rounded-full',
            person
              ? personFill(person)
              : on
                ? 'bg-brand-ink'
                : 'bg-line-strong',
          )}
          style={{ width: `${100 * share}%` }}
        />
      </View>
      {said !== null && (
        <Small className="min-w-10 text-right tabular-nums">{said}</Small>
      )}
    </View>
  )
}
