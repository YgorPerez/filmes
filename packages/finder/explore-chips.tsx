import { type ReactNode, useState } from 'react'
import { Image, ScrollView, Text, View } from 'react-native'
import { Choice, label, link } from './access'
import { heading, muted } from './cinema'
import {
  EXPLORE_WORDS,
  type ExploreChoice,
  type ExploreChrome,
} from './explore-chrome'
import type { GallerySearch } from './filter-query'
import type { Filters } from './discovery'
import { Overlay } from './overlay'

// Explorar's chips on the phone and the TV (#2154, map #2146): the same
// sort, quick chips, service logos and removable chips the web draws, from
// the chrome the server sends with the cards. A chip opens its menu over
// the screen (`Overlay`: a press outside it or Back closes it, #2712); a
// choice or a removable chip applies its query at once. The
// phone scrolls the row sideways; the TV wraps it, so the D-pad reaches
// every chip.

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
  more,
  television,
  preferred = false,
  highlight,
}: {
  chrome: ExploreChrome
  filters: Filters
  highlight?: string
  apply: (next: Filters, highlight?: string) => void
  /** Opens the panel of every filter. */
  more: () => void
  television: boolean
  /** The D-pad starts on the first chip (no result to start on). */
  preferred?: boolean
}) {
  const [open, setOpen] = useState<Menu>()
  const [said, setSaid] = useState('')
  const go = (next: GallerySearch, key?: string) => {
    setOpen(undefined)
    apply(filtersOf(next, filters), key)
  }
  const toggle = (menu: Menu) => setOpen(open === menu ? undefined : menu)
  const menu =
    open === 'sort'
      ? { choices: chrome.sort?.choices ?? [], foot: undefined }
      : chrome.quick.find((chip) => chip.id === open)
  const chips = [
    ...(chrome.sort
      ? [{ id: 'sort' as const, text: chrome.sort.text, on: false }]
      : []),
    ...chrome.quick,
  ].map((chip, i) => (
    <Choice
      compact={!television}
      key={chip.id}
      preferred={preferred && i === 0}
      selected={chip.on || open === chip.id}
      onPress={() => toggle(chip.id)}
      accessibilityLabel={chip.text + (open === chip.id ? ', aberto' : '')}
    >
      <Text
        className={
          television
            ? chip.on
              ? link
              : label
            : chip.on
              ? 'text-body-m text-brand-ink'
              : 'text-body-m text-fg'
        }
      >
        {chip.text} {open === chip.id ? '▴' : '▾'}
      </Text>
    </Choice>
  ))
  const moreChip = (
    <Choice compact={!television} key="more" onPress={more}>
      <Text className={label}>
        {chrome.more > 0
          ? EXPLORE_WORDS.moreFilters + ' · ' + chrome.more
          : EXPLORE_WORDS.moreFilters}
      </Text>
    </Choice>
  )
  return (
    <View className="gap-2">
      <ExploreTop
        highlight={highlight}
        chrome={chrome}
        go={go}
        television={television}
      />
      {television ? (
        <View className="flex-row flex-wrap gap-2">
          {chips}
          {moreChip}
        </View>
      ) : (
        <ScrollView horizontal showsHorizontalScrollIndicator={false}>
          <View className="flex-row gap-2">
            {moreChip}
            {chips}
          </View>
        </ScrollView>
      )}
      {menu && open && (
        <Overlay tv={television} close={() => setOpen(undefined)}>
          <Text accessibilityRole="header" className={heading}>
            {'text' in menu ? menu.text : chrome.sort?.text}
          </Text>
          <View className="flex-row flex-wrap gap-2">
            {menu.choices.map((choice, i) => (
              <MenuChoice
                key={choice.key}
                choice={choice}
                go={go}
                preferred={i === 0}
              />
            ))}
          </View>
          {menu.foot && <Text className={muted}>{menu.foot}</Text>}
        </Overlay>
      )}
      <ActiveChips
        chrome={chrome}
        take={(chip) => {
          setSaid(chip.removed)
          go(chip.without)
        }}
      />
      {said !== '' && (
        <Text accessibilityLiveRegion="polite" className={muted}>
          {said}
        </Text>
      )}
    </View>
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
    <Choice
      preferred={preferred}
      selected={choice.on}
      onPress={() => go(choice.next)}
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
  )
}

/** What is on, each a chip a tap takes out. */
function ActiveChips({
  chrome,
  take,
}: {
  chrome: ExploreChrome
  take: (chip: ExploreChrome['active'][number]) => void
}) {
  if (chrome.active.length === 0) return null
  return (
    <View className="flex-row flex-wrap gap-2">
      {chrome.active.map((chip) => (
        <Choice
          key={chip.key}
          selected={chip.state !== 'exclude'}
          excluded={chip.state === 'exclude'}
          accessibilityLabel={
            (chip.state === 'exclude' ? 'Tirar sem ' : 'Tirar ') + chip.label
          }
          onPress={() => take(chip)}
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
      ))}
    </View>
  )
}

/** The top of Explorar (#2182), as on the web: Filmes · Séries, then the
 * Destaques, each a choice that opens its query at once. The phone scrolls
 * the Destaques sideways; the TV wraps them, so the D-pad reaches each. */
function ExploreTop({
  highlight,
  chrome,
  go,
  television,
}: {
  chrome: ExploreChrome
  highlight?: string
  go: (next: GallerySearch, key?: string) => void
  television: boolean
}) {
  const choice = (item: ExploreChoice, key?: string) => (
    <Choice
      key={item.key}
      selected={item.on}
      preferred={!!key && key === highlight}
      onPress={() => go(item.next, key)}
      accessibilityLabel={item.label + (item.on ? ', ligado' : '')}
    >
      <Text className={item.on ? link : label}>
        {item.on ? '✓ ' : ''}
        {item.label}
      </Text>
    </Choice>
  )
  // Cached responses from before the top row still have the quick chips.
  if (!chrome.kinds) return null
  const shelves = chrome.shelves.map((item) => choice(item, item.key))
  // Todos, Filmes, Séries and Anime (#2714): the phone scrolls them
  // sideways like the Destaques, the TV wraps them for the D-pad.
  const row = (items: ReactNode[]) =>
    television ? (
      <View className="flex-row flex-wrap gap-2">{items}</View>
    ) : (
      <ScrollView horizontal showsHorizontalScrollIndicator={false}>
        <View className="flex-row gap-2">{items}</View>
      </ScrollView>
    )
  return (
    <View className="gap-2">
      <View accessibilityLabel={EXPLORE_WORDS.kinds}>
        {row(chrome.kinds.map((item) => choice(item)))}
      </View>
      {shelves.length > 0 && (
        <View accessibilityLabel={EXPLORE_WORDS.shelves}>{row(shelves)}</View>
      )}
    </View>
  )
}
