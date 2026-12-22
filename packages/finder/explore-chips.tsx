import { Fragment, type ReactNode, useRef, useState } from 'react'
import { ScrollView, Text, View, type ScrollViewInstance } from 'react-native'
import { Choice, label, link } from './access'
import { muted } from './cinema'
import {
  EXPLORE_ROW,
  EXPLORE_WORDS,
  type ExploreChoice,
  type ExploreChrome,
  type ExploreRowPart,
  type HighlightTarget,
  type QuickChipId,
} from './explore-chrome'
import { GALLERY_PARAMS } from './filter-fields'
import { filtersOn, gallerySearch, type GallerySearch } from './filter-query'
import type { Filters } from './discovery'
import { ToggleGroup, ToggleGroupItem } from './ui/toggle-group'

// Explorar's chip row on the phone and the TV (#2154, map #2146; #2716,
// spec #2709 D5): the same row the web draws, in `EXPLORE_ROW`'s order,
// from the chrome the server sends with the cards: the kind, the
// Destaques (Lançamentos, then the shelves), the quick filters, Ordenar
// and the chips of what is on. A facet chip (Gênero, Década, Nota mínima,
// Onde assistir, Já vi, Ordenar) opens that facet's full screen, as
// Filtros opens the facets (#2770, spec #2709 D7), and Back from it comes
// back here; a kind, a Destaque or a removable chip applies its query at
// once. The phone scrolls the row sideways; the TV wraps it, so the D-pad
// reaches every chip. Filtros sits beside the search (`FiltersChip`).

/** The app's filters for a query the chrome gives: the same fields as the
 * web's address, and the group the screen keeps (Assistir com). */
export function filtersOf(next: GallerySearch, current: Filters): Filters {
  const fields = Object.fromEntries(
    Object.entries(next).map(([key, value]) => [key, String(value)]),
  )
  return current.grupo ? { ...fields, grupo: current.grupo } : fields
}

/** The facet each chip of the row opens (#2770): its key among the
 * filters' groups (`discoveryGroups`). */
const FACET_OF: Readonly<Record<QuickChipId | 'sort', string>> = {
  genres: GALLERY_PARAMS.genres.include,
  decades: GALLERY_PARAMS.decades.include,
  services: GALLERY_PARAMS.services.include,
  rating: 'nota',
  seen: 'visto',
  sort: 'ordem',
}

export function ExploreChips({
  chrome,
  filters,
  apply,
  open,
  facet,
  television,
  preferred = false,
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
  /** The D-pad starts on the first chip (no result to start on). */
  preferred?: boolean
}) {
  const [said, setSaid] = useState('')
  const go = (next: GallerySearch, key?: string) => {
    apply(filtersOf(next, filters), key)
  }
  const scroller = useRef<ScrollViewInstance>(null)
  // On the phone, the row starts at a Destaque that is on, so it shows.
  const reveal = (x: number) =>
    scroller.current?.scrollTo({ x: Math.max(0, x - 16), animated: false })
  const choice = (item: ExploreChoice<unknown>, press: () => void) => (
    <View
      key={item.key}
      onLayout={
        item.on && !television
          ? (event) => reveal(event.nativeEvent.layout.x)
          : undefined
      }
    >
      <Choice
        compact={!television}
        selected={item.on}
        preferred={!!highlight && item.key === highlight}
        onPress={press}
        accessibilityLabel={item.label + (item.on ? ', ligado' : '')}
      >
        <Text className={item.on ? link : label}>
          {item.on ? '✓ ' : ''}
          {item.label}
        </Text>
      </Choice>
    </View>
  )
  // A facet chip opens its facet's full screen (#2770), the values there.
  const facets = [
    ...chrome.quick,
    ...(chrome.sort
      ? [{ id: 'sort' as const, text: chrome.sort.text, on: false }]
      : []),
  ].map((chip) => (
    <Choice
      key={chip.id}
      compact={!television}
      preferred={preferred && chip.id === chrome.quick[0]?.id}
      selected={chip.on}
      onPress={() => facet(FACET_OF[chip.id])}
      accessibilityLabel={chip.text}
    >
      <Text className={chip.on ? link : label}>{chip.text} ›</Text>
    </Choice>
  ))
  const parts: Record<ExploreRowPart, ReactNode> = {
    // Cached responses from before the top row have no kinds.
    kinds: chrome.kinds && (
      <Kinds key="kinds" kinds={chrome.kinds} go={go} television={television} />
    ),
    highlights: (chrome.highlights ?? []).map((item) =>
      choice(item, () => open(highlightFilters(item.next, filters))),
    ),
    shelves: chrome.shelves.map((item) =>
      choice(item, () => go(item.next, item.key)),
    ),
    quick: facets.filter((_, i) => i < chrome.quick.length),
    sort: facets.filter((_, i) => i >= chrome.quick.length),
    active: chrome.active.map((chip) => (
      <Choice
        key={chip.key}
        compact={!television}
        selected={chip.state !== 'exclude'}
        excluded={chip.state === 'exclude'}
        accessibilityLabel={
          (chip.state === 'exclude' ? 'Tirar sem ' : 'Tirar ') + chip.label
        }
        onPress={() => {
          setSaid(chip.removed)
          go(chip.without)
        }}
      >
        <Text
          className={
            chip.state === 'exclude'
              ? 'text-title-s text-on-excluded line-through'
              : link
          }
        >
          {chip.label} ✕
        </Text>
      </Choice>
    )),
  }
  const row = EXPLORE_ROW.map((part) => (
    <Fragment key={part}>{parts[part]}</Fragment>
  ))
  return (
    <View className="gap-1">
      {television ? (
        <View
          accessibilityLabel={EXPLORE_WORDS.shelves}
          className="flex-row flex-wrap items-center gap-2"
        >
          {row}
        </View>
      ) : (
        <ScrollView
          ref={scroller}
          horizontal
          showsHorizontalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          <View className="flex-row items-center gap-2">{row}</View>
        </ScrollView>
      )}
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
  television,
  preferred = false,
  onPress,
}: {
  filters: Filters
  television: boolean
  preferred?: boolean
  onPress: () => void
}) {
  if (filters.destaque) return null
  const { grupo: _, ...own } = filters
  const on = filtersOn(gallerySearch(own))
  return (
    <Choice
      compact={!television}
      selected={on > 0}
      preferred={preferred}
      onPress={onPress}
      accessibilityLabel={
        EXPLORE_WORDS.filters + (on > 0 ? `, ${on} ligados` : '')
      }
    >
      <Text className={on > 0 ? link : label}>
        {EXPLORE_WORDS.filters}
        {on > 0 ? ' · ' + on : ''}
      </Text>
    </Choice>
  )
}

/** Todos, Filmes, Séries and Anime (#2714): one of them, a ToggleGroup
 * (#2748), the row's first part. Pressing the one that is on opens it
 * again, as before; with a Destaque of its own on, none is. */
function Kinds({
  kinds,
  go,
  television,
}: {
  kinds: readonly ExploreChoice[]
  go: (next: GallerySearch) => void
  television: boolean
}) {
  const on = kinds.find((item) => item.on)
  return (
    <View accessibilityLabel={EXPLORE_WORDS.kinds}>
      <ToggleGroup
        type="single"
        value={on?.key}
        onValueChange={(key) => {
          const item = kinds.find((kind) => kind.key === key) ?? on
          if (item) go(item.next)
        }}
        className={television ? undefined : 'flex-nowrap'}
      >
        {kinds.map((item) => (
          <ToggleGroupItem
            key={item.key}
            value={item.key}
            accessibilityLabel={item.label + (item.on ? ', ligado' : '')}
          >
            <Text className={item.on ? link : label}>
              {item.on ? '✓ ' : ''}
              {item.label}
            </Text>
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
    </View>
  )
}
