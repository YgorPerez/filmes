import { Fragment, type ReactNode, useRef, useState } from 'react'
import {
  ScrollView,
  View,
  type LayoutChangeEvent,
  type ScrollViewInstance,
} from 'react-native'
import { muted } from './cinema'
import {
  EXPLORE_ROW,
  EXPLORE_WORDS,
  type ExploreChoice,
  type ExploreChrome,
  type ExploreRowPart,
  type HighlightTarget,
} from './explore-chrome'
import { QUICK_FACETS } from './filter-facets'
import { filtersOn, gallerySearch, type GallerySearch } from './filter-query'
import type { Filters } from './discovery'
import { Button } from './ui/button'
import { Text } from './ui/text'
import { ToggleGroup, ToggleGroupItem } from './ui/toggle-group'

// Explorar's chip row on the phone and the TV (#2154, map #2146; #2716,
// spec #2709 D5): the same row the web draws, in `EXPLORE_ROW`'s order,
// from the chrome the server sends with the cards: the kind, the
// Destaques (Lançamentos, then the shelves), the quick filters and the
// chips of what is on. A facet chip (Gênero, Década, Nota mínima,
// Onde assistir, Já vi) opens that facet's full screen, as
// Filtros opens the facets (#2770, spec #2709 D7), and Back from it comes
// back here; a kind, a Destaque or a removable chip applies its query at
// once. Every chip is a seat (DESIGN.md), and the row scrolls sideways: under
// the finger on the phone, with the focus on the TV, as Início's rows do
// (#2807). Filtros and Ordenar sit beside the search (`FiltersChip`,
// `DisplayChip`).

/** The app's filters for a query the chrome gives: the same fields as the
 * web's address, and the group the screen keeps (Assistir com). */
export function filtersOf(next: GallerySearch, current: Filters): Filters {
  const fields = Object.fromEntries(
    Object.entries(next).map(([key, value]) => [key, String(value)]),
  )
  return current.grupo ? { ...fields, grupo: current.grupo } : fields
}

/** A chip of the row, in the seat shape. */
export function Seat({
  children,
  label,
  selected,
  excluded,
  preferred = false,
  onLayout,
  onPress,
}: {
  children: ReactNode
  /** What the chip says to a screen reader. */
  label: string
  selected: boolean
  excluded?: boolean
  preferred?: boolean
  onLayout?: (event: LayoutChangeEvent) => void
  onPress: () => void
}) {
  return (
    <Button
      size="seat"
      onLayout={onLayout}
      focusable
      selected={selected}
      excluded={excluded}
      hasTVPreferredFocus={preferred}
      accessibilityLabel={label}
      accessibilityState={{ selected }}
      onPress={onPress}
    >
      <Text className={excluded ? 'text-on-excluded line-through' : undefined}>
        {children}
      </Text>
    </Button>
  )
}

export function ExploreChips({
  chrome,
  filters,
  apply,
  open,
  facet,
  television,
  preferred = false,
  returned,
  highlight,
}: {
  chrome: ExploreChrome
  filters: Filters
  highlight?: string
  apply: (next: Filters, highlight?: string) => void
  /** Opens a Destaque of its own (Lançamentos), or the plain Explorar. */
  open: (next: Filters) => void
  /** Opens a facet's full screen (#2770). */
  facet: (key: string) => void
  television: boolean
  /** The D-pad starts on the row (no result to start on). */
  preferred?: boolean
  /** The facet she just left (#2918): the focus goes back to its chip. */
  returned?: string
}) {
  const [said, setSaid] = useState('')
  const go = (next: GallerySearch, key?: string) => {
    apply(filtersOf(next, filters), key)
  }
  const scroller = useRef<ScrollViewInstance>(null)
  // The row starts at a Destaque that is on, so it shows. With no result to
  // start on, the TV's focus starts there too, or on the first facet: a chip
  // out of the row's sight would take the focus unseen (#2807).
  const on = [...(chrome.highlights ?? []), ...chrome.shelves].find(
    (item) => item.on,
  )
  const start =
    chrome.quick.find(({ id }) => QUICK_FACETS[id] === returned)?.id ??
    highlight ??
    (preferred ? (on?.key ?? chrome.quick[0]?.id) : undefined)
  const reveal = (x: number) =>
    scroller.current?.scrollTo({ x: Math.max(0, x - 16), animated: false })
  const choice = (item: ExploreChoice<unknown>, press: () => void) => (
    <View
      key={item.key}
      onLayout={
        item.on || (television && item.key === start)
          ? (event) => reveal(event.nativeEvent.layout.x)
          : undefined
      }
    >
      <Seat
        selected={item.on}
        preferred={item.key === start}
        onPress={press}
        label={item.label + (item.on ? ', ligado' : '')}
      >
        {item.on ? '✓ ' : ''}
        {item.label}
      </Seat>
    </View>
  )
  // A facet chip opens its facet's full screen (#2770), the values there.
  const facets = chrome.quick.map((chip) => (
    <Seat
      key={chip.id}
      preferred={chip.id === start}
      onLayout={
        television && chip.id === start
          ? (event) => reveal(event.nativeEvent.layout.x)
          : undefined
      }
      selected={chip.on}
      onPress={() => facet(QUICK_FACETS[chip.id])}
      label={chip.text}
    >
      {chip.text} ›
    </Seat>
  ))
  const parts: Record<ExploreRowPart, ReactNode> = {
    // Cached responses from before the top row have no kinds.
    kinds: chrome.kinds && <Kinds key="kinds" kinds={chrome.kinds} go={go} />,
    highlights: (chrome.highlights ?? []).map((item) =>
      choice(item, () => open(highlightFilters(item.next, filters))),
    ),
    shelves: chrome.shelves.map((item) =>
      choice(item, () => go(item.next, item.key)),
    ),
    quick: facets,
    active: chrome.active.map((chip) => (
      <Seat
        key={chip.key}
        selected={chip.state !== 'exclude'}
        excluded={chip.state === 'exclude'}
        label={
          (chip.state === 'exclude' ? 'Tirar sem ' : 'Tirar ') + chip.label
        }
        onPress={() => {
          setSaid(chip.removed)
          go(chip.without)
        }}
      >
        {chip.label} ✕
      </Seat>
    )),
  }
  return (
    <View className="gap-1">
      {/* The room of the focus ring, which the row would cut. */}
      <ScrollView
        ref={scroller}
        horizontal
        showsHorizontalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        className="m-[-3px]"
        contentContainerClassName="p-[3px]"
      >
        <View
          accessibilityLabel={television ? EXPLORE_WORDS.shelves : undefined}
          className="flex-row items-center gap-2"
        >
          {EXPLORE_ROW.map((part) => (
            <Fragment key={part}>{parts[part]}</Fragment>
          ))}
        </View>
      </ScrollView>
      {said !== '' && (
        <Text accessibilityLiveRegion="polite" className={muted}>
          {said}
        </Text>
      )}
    </View>
  )
}

/** A Destaque's filters: its own list, or the plain Explorar, in the
 * group the screen keeps. */
const highlightFilters = (
  { destaque }: HighlightTarget,
  current: Filters,
): Filters => ({
  ...(destaque && { destaque }),
  ...(current.grupo && { grupo: current.grupo }),
})

/** "Filtros" with how many filters are on, beside the search (#2716):
 * opens the panel of every filter. None while a Destaque of its own is
 * on, whose list the Galeria's filters do not narrow. */
export function FiltersChip({
  filters,
  preferred = false,
  onPress,
}: {
  filters: Filters
  preferred?: boolean
  onPress: () => void
}) {
  if (filters.destaque) return null
  const { grupo: _, ...own } = filters
  const on = filtersOn(gallerySearch(own))
  return (
    <Seat
      selected={on > 0}
      preferred={preferred}
      onPress={onPress}
      label={EXPLORE_WORDS.filters + (on > 0 ? `, ${on} ligados` : '')}
    >
      {EXPLORE_WORDS.filters}
      {on > 0 ? ' · ' + on : ''}
    </Seat>
  )
}

/** Ordenar, beside Filtros (#2942): two arrows on the phone, the order on
 * beside them on the TV. It opens "Ordenar e exibir". None where the list
 * has an order of its own (a group, a Destaque like Lançamentos). */
export function DisplayChip({
  sort,
  television,
  preferred = false,
  onPress,
}: {
  sort: ExploreChrome['sort']
  television: boolean
  /** The TV's focus lands here: she is back from it. */
  preferred?: boolean
  onPress: () => void
}) {
  if (!sort) return null
  const on = sort.choices.find((choice) => choice.on)
  return (
    <Seat
      selected={!!on && on !== sort.choices[0]}
      label={EXPLORE_WORDS.displayNow(sort.short)}
      preferred={preferred}
      onPress={onPress}
    >
      ↑↓{television ? ' ' + sort.short : ''}
    </Seat>
  )
}

/** Todos, Filmes, Séries and Anime (#2714): one of them, a ToggleGroup
 * (#2748), the row's first part. Pressing the one that is on opens it
 * again, as before; with a Destaque of its own on, none is. */
function Kinds({
  kinds,
  go,
}: {
  kinds: readonly ExploreChoice[]
  go: (next: GallerySearch) => void
}) {
  const on = kinds.find((item) => item.on)
  return (
    <View accessibilityLabel={EXPLORE_WORDS.kinds}>
      <ToggleGroup
        type="single"
        size="seat"
        value={on?.key}
        onValueChange={(key) => {
          const item = kinds.find((kind) => kind.key === key) ?? on
          if (item) go(item.next)
        }}
        className="flex-nowrap"
      >
        {kinds.map((item) => (
          <ToggleGroupItem
            key={item.key}
            value={item.key}
            accessibilityLabel={item.label + (item.on ? ', ligado' : '')}
          >
            <Text>
              {item.on ? '✓ ' : ''}
              {item.label}
            </Text>
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
    </View>
  )
}
