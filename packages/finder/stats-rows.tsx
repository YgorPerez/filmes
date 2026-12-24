// A row of the lists of the Estatísticas on the phone and the TV (#3195), as the site's `stats-rows.tsx`: a person with
// her photo, a genre with its bar, or a list of the progress with its ring.
import { Animated, ScrollView, View } from 'react-native'
import { cn } from './cn'
import { Chevron } from './mark-glyph'
import { Small } from './stats-behind'
import { useEntrance } from './stats-charts'
import {
  entryRow,
  isOfPeople,
  progressRing,
  type StatsOrder,
  type StatsRing,
} from './stats-lists'
import { STATS_PAGE } from './stats-page'
import { useStatsPlace, useWayBack } from './stats-place'
import type { StatsFace } from './stats-reads'
import { Stars } from './star-scale'
import { Avatar, AvatarFallback, AvatarImage } from './ui/avatar'
import { Button } from './ui/button'
import { Text } from './ui/text'
import { initialsOf } from './words'

/** One choice of a few, or several of them, in a line that scrolls sideways where it does not fit. */
export function Chips<V extends string>({
  label,
  options,
  value,
  choose,
}: {
  label: string
  options: readonly { readonly id: V; readonly label: string }[]
  /** What is on: the one, or each of several. */
  value: V | readonly V[]
  choose: (value: V) => void
}) {
  if (options.length < 2) return null
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      role="group"
      accessibilityLabel={label}
      className="m-[-3px]"
      contentContainerClassName="gap-2 p-[3px]"
    >
      {options.map((option) => {
        const on = Array.isArray(value)
          ? value.includes(option.id)
          : option.id === value
        return (
          <Button
            key={option.id}
            size="seat"
            focusable
            selected={on}
            accessibilityState={{ selected: on }}
            onPress={() => choose(option.id)}
          >
            <Text>
              {on ? '✓ ' : ''}
              {option.label}
            </Text>
          </Button>
        )
      })}
    </ScrollView>
  )
}

/** The Pessoas she may compare; the ones on, in `value`. */
export function PeopleChips({
  people,
  value,
  choose,
}: {
  people: readonly { readonly slug: string; readonly name: string }[]
  value: readonly string[]
  choose: (slug: string) => void
}) {
  return (
    <View className="gap-1">
      <Text className="text-fg-2">{STATS_PAGE.compare}</Text>
      <Chips
        label={STATS_PAGE.people}
        options={people.map(({ slug, name }) => ({ id: slug, label: name }))}
        value={value}
        choose={choose}
      />
    </View>
  )
}

const ALWAYS = 'sempre'

/** Sempre, then each year with something, the latest first. */
export function YearChips({
  years,
  year,
  choose,
}: {
  years: readonly number[]
  year: number | null
  choose: (year: number | null) => void
}) {
  const all = [...new Set([...years, ...(year === null ? [] : [year])])].sort(
    (a, b) => b - a,
  )
  return (
    <Chips
      label={STATS_PAGE.years}
      options={[
        { id: ALWAYS, label: STATS_PAGE.always },
        ...all.map((one) => ({ id: String(one), label: String(one) })),
      ]}
      value={year === null ? ALWAYS : String(year)}
      choose={(id) => choose(id === ALWAYS ? null : Number(id))}
    />
  )
}

function Face({ name, photo }: { name: string; photo: string | null }) {
  return (
    <Avatar alt={name} accessible={false} className="size-11">
      {photo !== null && <AvatarImage source={{ uri: photo }} />}
      <AvatarFallback>
        <Text className="text-control-s text-fg-2" maxFontSizeMultiplier={1.2}>
          {initialsOf(name)}
        </Text>
      </AvatarFallback>
    </Avatar>
  )
}

const valueOf = ({ titles, mean }: StatsFace, order: StatsOrder) =>
  order === 'watched' ? titles : (mean ?? 0)

export function EntryRow({
  of,
  entry,
  order,
  top,
  open,
  onPress,
}: {
  /** The list it is of. */
  of: string
  entry: StatsFace
  order: StatsOrder
  /** What a whole bar is worth. */
  top: number
  /** Whether its posters are under it; absent where they open elsewhere. */
  open?: boolean
  onPress: (name: string) => void
}) {
  const { scope } = useStatsPlace()
  const row = entryRow(entry, scope)
  const people = isOfPeople(of)
  const name = `row/${entry.key}`
  const back = useWayBack(name)
  return (
    <Button
      size="row"
      focusable
      accessibilityLabel={row.caption}
      accessibilityState={{ expanded: open }}
      onPress={() => onPress(name)}
      {...back}
    >
      <View className="flex-row items-center gap-3">
        {people && <Face name={row.name} photo={entry.photo} />}
        <View className="flex-1 gap-1.5">
          <View className="flex-row flex-wrap items-baseline justify-between gap-x-3">
            <Text className={cn('shrink', open && 'font-strong')}>
              {row.name}
            </Text>
            <View className="flex-row items-center gap-2">
              <Small>{row.count}</Small>
              {row.mean !== null && <Stars rating={row.mean} mean />}
            </View>
          </View>
          {!people && (
            <View className="h-1.5 overflow-hidden rounded-full bg-line">
              <View
                className={cn(
                  'h-full rounded-full',
                  open ? 'bg-brand-ink' : 'bg-line-strong',
                )}
                style={{ width: `${(100 * valueOf(entry, order)) / top}%` }}
              />
            </View>
          )}
        </View>
        <Chevron to={open === undefined ? 'right' : open ? 'up' : 'down'} />
      </View>
    </Button>
  )
}

/** A list of the progress, in the whole of them. */
export function RingRow({
  entry,
  onPress,
}: {
  entry: StatsFace
  onPress: (name: string) => void
}) {
  const { scope } = useStatsPlace()
  const ring = progressRing(entry, scope)
  const name = `row/${entry.key}`
  const back = useWayBack(name)
  return (
    <Button
      size="row"
      focusable
      accessibilityLabel={ring.caption}
      onPress={() => onPress(name)}
      {...back}
    >
      <View className="flex-row items-center gap-3">
        <Ring share={ring.share}>{ring.count}</Ring>
        <RingWords ring={ring} />
        <Chevron to="right" />
      </View>
    </Button>
  )
}

/** The list, how many it has and whose it is, beside its ring. */
export function RingWords({ ring }: { ring: StatsRing }) {
  return (
    <View className="flex-1">
      <Text>{ring.name}</Text>
      <Small>{ring.of}</Small>
      {ring.note !== null && <Small>{ring.note}</Small>}
    </View>
  )
}

const SIZE = 56
const HALF = SIZE / 2

/** The least of the ring one title fills: 1 of 1.654 is still something. */
const LEAST = 0.02

/** How much of a list is done, as a ring around the count: the site's `progress-ring.tsx`, in Views, as the app draws no
 * SVG. Each side shows its half of a ring that turns into it. */
export function Ring({ share, children }: { share: number; children: string }) {
  const drawn = share <= 0 ? 0 : Math.min(1, Math.max(LEAST, share))
  return (
    <View className="size-14 shrink-0 items-center justify-center">
      <View className="absolute inset-0 rounded-full border-[5px] border-line" />
      {drawn > 0 && (
        <>
          <Side at={HALF} share={drawn} from={0} />
          <Side at={0} share={drawn} from={0.5} />
        </>
      )}
      <Text
        className="text-control-s tabular-nums"
        numberOfLines={1}
        maxFontSizeMultiplier={1}
      >
        {children}
      </Text>
    </View>
  )
}

const WINDOW = {
  position: 'absolute',
  top: 0,
  width: HALF,
  height: SIZE,
  overflow: 'hidden',
} as const

/** The half of the ring that starts at `at`, which fills from the share `from` on. */
function Side({
  at,
  share,
  from,
}: {
  at: number
  share: number
  from: 0 | 0.5
}) {
  const grown = useEntrance()
  const turned = Math.min(0.5, Math.max(0, share - from)) * 360 - 180
  return (
    <View style={{ ...WINDOW, left: at }}>
      <Animated.View
        style={{
          position: 'absolute',
          left: -at,
          width: SIZE,
          height: SIZE,
          transform: [
            {
              rotate: grown.interpolate({
                inputRange: [0, 1],
                outputRange: ['-180deg', `${turned}deg`],
              }),
            },
          ],
        }}
      >
        <View style={{ ...WINDOW, left: at }}>
          <View
            className="absolute rounded-full border-[5px] border-brand-ink"
            style={{ left: -at, width: SIZE, height: SIZE }}
          />
        </View>
      </Animated.View>
    </View>
  )
}
