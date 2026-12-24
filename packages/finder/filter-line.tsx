import {
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type Ref,
} from 'react'
import {
  ScrollView,
  Text,
  TVFocusGuideView,
  View,
  type ScrollViewInstance,
} from 'react-native'
import type { FacetValue } from './filter-facets'
import {
  FILTER_LAYOUT_WORDS,
  arrangeLine,
  fitting,
  type MeasuredLine,
} from './filter-layout'
import { OPEN_VALUES } from './filter-navigation'
import type { ViewNode } from './native-refs'
import { theme } from './theme'
import { TriSeat } from './tri-seat'
import { Button } from './ui/button'
import { Text as Words } from './ui/text'

// A line of Filtros' first screen on the phone and the TV (#3177, D23 of
// #3166): the chips of one filter, on one line that scrolls sideways, under
// the finger or after the TV's focus. What is on as Filtros opens is in
// view, first when it would not be; from then on no chip changes place.

const GAP = 8
/** What a chip grows by when it goes on: the mark and its gap. */
const GROWTH = 22

/** How many of a line's values she sees without moving it. */
function useLine(
  values: readonly FacetValue[],
  opened: ReadonlySet<string>,
  television: boolean,
) {
  const line = useRef<ViewNode>(null)
  const chips = useRef(new Map<string, ViewNode>())
  const [measured, setMeasured] = useState<MeasuredLine>()
  const gutter = television ? theme.spacing.gutterWide : theme.spacing.gutter
  const [first] = useState(values)
  // Before it is painted, so no chip is seen to move.
  useLayoutEffect(() => {
    const room = line.current?.getBoundingClientRect().width
    if (room === undefined) return
    const grows = new Set(
      first.flatMap(({ value, state }) => (state === 'none' ? [value] : [])),
    )
    setMeasured({
      widths: new Map(
        [...chips.current].map(([value, chip]) => [
          value,
          chip.getBoundingClientRect().width + (grows.has(value) ? GROWTH : 0),
        ]),
      ),
      room: room - 2 * gutter,
      gap: GAP,
      lines: 1,
    })
  }, [first, gutter])
  const isOn = (value: string) => opened.has(value)
  const candidates = values
    .filter(({ value }, i) => i < OPEN_VALUES || isOn(value))
    .map(({ value }) => value)
  const { values: order, fit } = measured
    ? arrangeLine(candidates, isOn, (each) => fitting(each, measured))
    : { values: candidates, fit: values.length }
  return {
    line,
    chip: (value: string) => (node: ViewNode | null) => {
      if (node) chips.current.set(value, node)
      else chips.current.delete(value)
    },
    shown: order.flatMap(
      (value) => values.find((v) => v.value === value) ?? [],
    ),
    hides: fit < values.length,
  }
}

type LineProps = {
  title: string
  values: readonly FacetValue[]
  /** The values on as Filtros opened. */
  opened: ReadonlySet<string>
  television: boolean
  /** What is on and is not on the line, said beside the title. */
  note: (inView: (value: string) => boolean) => string | undefined
  press: (value: string) => void
  /** Opens the filter's page; none, the line has it all. `always`, the page
   * has more than the values; `preferred`, the TV's focus is back on it. */
  all?: { open: () => void; always: boolean; preferred: boolean }
  /** The TV's left goes on from the first chip, to what stands beside the
   * lines (O que assistir?). */
  leaves?: boolean
  /** The TV's focus lands on the line's first chip, or on this value's. */
  first: boolean
  landing?: string
  /** The line's first chip. */
  ref?: Ref<ViewNode>
}

export function FilterLine({ title, television, ref, ...props }: LineProps) {
  const { values, opened, press, all, first, landing } = props
  const { line, chip, shown, hides } = useLine(values, opened, television)
  const more = all && (hides || all.always) ? all : undefined
  return (
    <View className="gap-1.5">
      <LineHead
        title={title}
        note={props.note((value) => shown.some((each) => each.value === value))}
        // The TV's is the line's last chip: up and down change filter.
        onAll={television ? undefined : more?.open}
      />
      <View ref={line} style={bleed(television)}>
        <Row
          television={television}
          atEnd={television && more?.preferred}
          leaves={props.leaves}
        >
          {shown.map(({ value, label, state }, i) => (
            <View key={value} ref={chip(value)} collapsable={false}>
              <TriSeat
                ref={i === 0 ? ref : undefined}
                label={label}
                state={state}
                preferred={value === landing || (first && i === 0)}
                onPress={() => press(value)}
              />
            </View>
          ))}
          {television && more && (
            <Button
              size="seat"
              focusable
              hasTVPreferredFocus={more.preferred}
              accessibilityLabel={FILTER_LAYOUT_WORDS.showAllOf(title)}
              onPress={more.open}
            >
              <Words>{FILTER_LAYOUT_WORDS.showAll} ›</Words>
            </Button>
          )}
        </Row>
      </View>
    </View>
  )
}

/** Out of the page's margin, where what scrolls sideways goes. */
export const bleed = (television: boolean) => ({
  marginHorizontal: -(television
    ? theme.spacing.gutterWide
    : theme.spacing.gutter),
})

/** What scrolls sideways. On the TV the focus stays on the line as it walks
 * it, and comes back to the chip it left. */
export function Row({
  television,
  atEnd,
  leaves,
  children,
}: {
  television: boolean
  leaves?: boolean
  /** Opens scrolled to its last chip, the one that takes the focus: the
   * focus a page opens with does not scroll the line by itself. */
  atEnd?: boolean
  children: ReactNode
}) {
  const scroll = useRef<ScrollViewInstance>(null)
  const moved = useRef(false)
  const chips = (
    <ScrollView
      ref={scroll}
      onContentSizeChange={() => {
        // Once: from then on she moves it.
        if (!atEnd || moved.current) return
        moved.current = true
        scroll.current?.scrollToEnd({ animated: false })
      }}
      horizontal
      showsHorizontalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={{
        gap: GAP,
        // The room of the focus ring, which the line would cut.
        paddingVertical: 3,
        paddingHorizontal: television
          ? theme.spacing.gutterWide
          : theme.spacing.gutter,
      }}
    >
      {children}
    </ScrollView>
  )
  return television ? <Walked leaves={leaves}>{chips}</Walked> : chips
}

/** A line the remote walks with left and right. */
export const Walked = ({
  leaves = false,
  children,
}: {
  leaves?: boolean
  children: ReactNode
}) => (
  <TVFocusGuideView autoFocus trapFocusLeft={!leaves} trapFocusRight>
    {children}
  </TVFocusGuideView>
)

/** A line's title, what is on out of its sight, and Ver todos. */
export function LineHead({
  title,
  note,
  all = FILTER_LAYOUT_WORDS.showAll,
  onAll,
}: {
  title: string
  note?: string
  /** The words of the way to its page. */
  all?: string
  onAll?: () => void
}) {
  return (
    <View className="my-[-8px] min-h-control flex-row items-center gap-3">
      <Text accessibilityRole="header" className="text-title-s text-fg">
        {title}
      </Text>
      <Text
        numberOfLines={1}
        className="min-w-0 flex-1 text-caption text-brand-ink"
      >
        {note}
      </Text>
      {onAll && (
        <Button
          variant="quiet"
          focusable
          className="mr-[-9px]"
          accessibilityLabel={`${all}, ${title}`}
          onPress={onAll}
        >
          <Words className="text-body-m text-fg-2">{all} ›</Words>
        </Button>
      )}
    </View>
  )
}
