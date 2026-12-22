import { Fragment, type ReactNode, useRef, useState } from 'react'
import {
  Image,
  ScrollView,
  Text,
  View,
  type ScrollViewInstance,
} from 'react-native'
import { Choice, label, link } from './access'
import { muted } from './cinema'
import {
  EXPLORE_ROW,
  EXPLORE_WORDS,
  type ExploreChoice,
  type ExploreChrome,
  type ExploreRowPart,
  type HighlightTarget,
} from './explore-chrome'
import { filtersOn, gallerySearch, type GallerySearch } from './filter-query'
import type { Filters } from './discovery'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from './ui/dropdown-menu'
import { ToggleGroup, ToggleGroupItem } from './ui/toggle-group'

// Explorar's chip row on the phone and the TV (#2154, map #2146; #2716,
// spec #2709 D5): the same row the web draws, in `EXPLORE_ROW`'s order,
// from the chrome the server sends with the cards: the kind, the
// Destaques (Lançamentos, then the shelves), the quick filters, Ordenar
// and the chips of what is on. A chip opens its menu over the screen (a
// `DropdownMenu`, #2748: its chip again, a press outside it or Back
// closes it, #2712); a choice or a removable chip applies its query at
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

type Menu = 'sort' | ExploreChrome['quick'][number]['id']

export function ExploreChips({
  chrome,
  filters,
  apply,
  open,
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
  television: boolean
  /** The D-pad starts on the first chip (no result to start on). */
  preferred?: boolean
}) {
  const [menu, setMenu] = useState<Menu>()
  const [said, setSaid] = useState('')
  const go = (next: GallerySearch, key?: string) => {
    setMenu(undefined)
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
  const menus = [
    ...chrome.quick,
    ...(chrome.sort
      ? [
          {
            id: 'sort' as const,
            text: chrome.sort.text,
            on: false,
            choices: chrome.sort.choices,
            foot: undefined,
          },
        ]
      : []),
  ].map((chip) => (
    <DropdownMenu
      key={chip.id}
      onOpenChange={(opened) =>
        setMenu((now) => (opened ? chip.id : now === chip.id ? undefined : now))
      }
    >
      <DropdownMenuTrigger asChild>
        <Choice
          compact={!television}
          preferred={preferred && chip.id === chrome.quick[0]?.id}
          selected={chip.on || menu === chip.id}
          accessibilityLabel={chip.text + (menu === chip.id ? ', aberto' : '')}
        >
          <Text className={chip.on ? link : label}>
            {chip.text} {menu === chip.id ? '▴' : '▾'}
          </Text>
        </Choice>
      </DropdownMenuTrigger>
      <DropdownMenuContent side={television ? 'center' : 'bottom'}>
        <DropdownMenuLabel>{chip.text}</DropdownMenuLabel>
        <View className="flex-row flex-wrap gap-2">
          {chip.choices.map((item, i) => (
            <MenuChoice
              key={item.key}
              choice={item}
              go={go}
              preferred={i === 0}
            />
          ))}
        </View>
        {chip.foot && <Text className={muted}>{chip.foot}</Text>}
      </DropdownMenuContent>
    </DropdownMenu>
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
    quick: menus.filter((_, i) => i < chrome.quick.length),
    sort: menus.filter((_, i) => i >= chrome.quick.length),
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

/** One choice of an open menu: a service with its logo before its name. */
function MenuChoice({
  choice,
  go,
  preferred,
}: {
  choice: ExploreChoice
  go: (next: GallerySearch) => void
  /** The D-pad starts here when the menu opens. */
  preferred: boolean
}) {
  const logo = choice.logo?.logo
  return (
    <DropdownMenuItem asChild onPress={() => go(choice.next)}>
      <Choice
        preferred={preferred}
        selected={choice.on}
        accessibilityLabel={choice.label + (choice.on ? ', ligado' : '')}
      >
        <View className="flex-row items-center gap-2">
          {logo && (
            <Image
              accessible={false}
              source={{ uri: logo }}
              style={{ width: 28, height: 28, borderRadius: 6 }}
            />
          )}
          <Text className={choice.on ? link : label}>
            {choice.on ? '✓ ' : ''}
            {choice.label}
          </Text>
        </View>
      </Choice>
    </DropdownMenuItem>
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
