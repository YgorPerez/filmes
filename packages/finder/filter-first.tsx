import { Fragment, type Ref } from 'react'
import { Text, View } from 'react-native'
import { pick, type Filters, type Group, type Option } from './discovery'
import { EXPLORE_WORDS } from './explore-words'
import { FILTER_SCREEN_WORDS as WORDS, toggleRow } from './filter-facets'
import {
  EXPLORE_FILTERS,
  chooseWritten,
  filterLines,
  filterPage,
  filterRows,
  namedValues,
  summaryOn,
  type FilterLine as Line,
  type FilterRow,
} from './filter-layout'
import { FilterLine, LineHead, Walked } from './filter-line'
import type { FacetSummary } from './filter-navigation'
import type { ViewNode } from './native-refs'
import type { FilterDraft } from './title-search'
import { TriSeat } from './tri-seat'
import { Button } from './ui/button'
import { Separator } from './ui/separator'
import { Text as Words } from './ui/text'
import { ToggleGroup, ToggleGroupItem } from './ui/toggle-group'

// Filtros' first screen on the phone and the TV (#3177, D23 of #3166), from
// the site's own description, `filter-layout.ts`: a line of chips for each
// main filter, then the rows of Mais filtros with what each has on.

export type FirstScreenProps = {
  groups: readonly Group[]
  /** What Filtros opened with: the values on then are the first in view. */
  opened: Filters
  draft: FilterDraft
  television: boolean
  change: (filters: Filters, found?: readonly Option[]) => void
  /** Opens a page; `from`, what the TV's focus comes back to. */
  open: (page: string, from: string) => void
  /** The first chip, where Limpar leaves the TV's focus. */
  startRef: Ref<ViewNode>
}

/** Where the TV's focus was: a line's Ver todos, or one of its chips. */
const allSpot = (key: string) => 'all:' + key
export const chipSpot = (key: string, value: string) => key + ':' + value

export function FirstScreen(props: FirstScreenProps) {
  const { groups, draft, television, startRef } = props
  const lines = filterLines(EXPLORE_FILTERS, groups, draft.filters)
  const rows = filterRows(EXPLORE_FILTERS, groups, draft.filters, draft.found)
  const last = television ? draft.last : undefined
  const back =
    last !== undefined &&
    (rows.some((row) => row.key === last) ||
      lines.some(
        ({ group }) =>
          last === allSpot(group.key) || last.startsWith(group.key + ':'),
      ))
  return (
    <View className="gap-4">
      {lines.map((line, i) => (
        <LineOf
          key={line.group.key}
          {...props}
          line={line}
          first={television && !back && i === 0}
          startRef={i === 0 ? startRef : undefined}
        />
      ))}
      <View className="pt-2">
        <Text
          accessibilityRole="header"
          className="pb-1 text-control-s text-fg-2"
        >
          {EXPLORE_WORDS.moreFilters}
        </Text>
        {rows.map((row, i) => (
          <View key={row.key}>
            {i > 0 && <Separator className="bg-line" />}
            <Row
              row={row}
              preferred={back && last === row.key}
              open={() => props.open(row.key, row.key)}
            />
          </View>
        ))}
      </View>
    </View>
  )
}

type LineOfProps = Omit<FirstScreenProps, 'startRef'> & {
  line: Line
  /** The TV's focus starts on it. */
  first: boolean
  startRef?: Ref<ViewNode>
}

/** One main filter, in its pattern. */
function LineOf({ line, startRef, ...props }: LineOfProps) {
  const { group } = line
  const { opened, draft, television, change } = props
  const { filters, found, last } = draft
  if (line.pattern === 'written') return <Written {...props} group={group} />
  if (line.pattern === 'switch') return <Unseen {...props} group={group} />
  const on = namedValues(group, opened, found).filter(
    ({ state }) => state !== 'none',
  )
  const from = allSpot(group.key)
  const [left, value] = last?.split(':') ?? []
  return (
    <FilterLine
      ref={startRef}
      title={group.title}
      values={namedValues(group, filters, found)}
      opened={new Set(on.map((each) => each.value))}
      television={television}
      note={(inView) => summaryOn([group], filters, found, inView)?.text}
      press={(pressed) => change(pick(filters, group, pressed))}
      first={props.first}
      landing={television && left === group.key ? value : undefined}
      all={
        line.opens
          ? {
              open: () => props.open(group.key, from),
              always: hasMore(props, group.key),
              preferred: television && last === from,
            }
          : undefined
      }
    />
  )
}

/** Whether a filter's page has more than its values: a service's offers. */
const hasMore = (
  { groups, draft }: Pick<LineOfProps, 'groups' | 'draft'>,
  key: string,
) =>
  (filterPage(EXPLORE_FILTERS, groups, key, draft.filters)?.groups.length ??
    0) > 1

type OneFilter = Pick<LineOfProps, 'draft' | 'television' | 'change'> & {
  group: Group
}

/** Já vi written out: Tanto faz, Já vi and Não vi, side by side. */
function Written({ group, draft, television, change }: OneFilter) {
  const any = 'tanto-faz'
  const on = draft.filters[group.key] ?? any
  const track = (
    <ToggleGroup
      type="single"
      size="segment"
      aria-label={group.title}
      style={television ? { width: 480 } : undefined}
      value={on}
      // Pressing the one that is on leaves it on.
      onValueChange={(value) =>
        change(
          chooseWritten(
            group,
            draft.filters,
            !value || value === any ? null : value,
          ),
        )
      }
    >
      {[{ value: any, label: EXPLORE_WORDS.seenAny }, ...group.options].map(
        ({ value, label }) => (
          <ToggleGroupItem
            key={value}
            value={value}
            accessibilityLabel={
              `${label}, ${group.title}` + (value === on ? ', ligado' : '')
            }
          >
            <Words className="text-center">{label}</Words>
          </ToggleGroupItem>
        ),
      )}
    </ToggleGroup>
  )
  return (
    <View className="gap-1.5">
      <LineHead title={group.title} />
      {television ? <Walked>{track}</Walked> : track}
    </View>
  )
}

/** In a group, "Só o que ninguém viu" in Já vi's place. */
function Unseen({ group, draft, television, change }: OneFilter) {
  const chip = (
    <View className="flex-row">
      <TriSeat
        label={WORDS.nobodySaw}
        state={draft.filters[group.key] === 'todos' ? 'none' : 'include'}
        onPress={() => change(toggleRow(group, draft.filters))}
      />
    </View>
  )
  return (
    <View className="gap-1.5">
      <LineHead title={group.title} />
      {television ? <Walked>{chip}</Walked> : chip}
    </View>
  )
}

/** A row of Mais filtros: its title and what is on in it. */
function Row({
  row: { title, summary },
  preferred,
  open,
}: {
  row: FilterRow
  preferred: boolean
  open: () => void
}) {
  return (
    <Button
      variant="quiet"
      focusable
      hasTVPreferredFocus={preferred}
      accessibilityLabel={title + (summary ? ', ' + summary.text : '')}
      onPress={open}
      className="mr-[-9px] flex-row items-center gap-3"
    >
      {/* What is on goes under the title where the font leaves it no room. */}
      <View className="flex-1 flex-row flex-wrap items-center gap-x-3">
        <Text className="text-title-s text-fg">{title}</Text>
        {summary && <Picks {...summary} />}
      </View>
      <Text className="text-title-m text-fg-2" accessible={false}>
        ›
      </Text>
    </Button>
  )
}

/** What is picked in a row, the excluded struck through. */
function Picks({ picks, rest }: FacetSummary) {
  return (
    <Text
      numberOfLines={1}
      className="min-w-0 shrink grow basis-24 text-right text-body-m text-brand-ink"
    >
      {picks.map(({ label, excluded }, i) => (
        <Fragment key={label}>
          {i > 0 && ', '}
          <Text className={excluded ? 'text-fg-2 line-through' : undefined}>
            {label}
          </Text>
        </Fragment>
      ))}
      {rest > 0 && ` +${rest}`}
    </Text>
  )
}
