import { useRef, useState } from 'react'
import { ScrollView, Text, View } from 'react-native'
import { heading } from './cinema'
import { excludeOf, type Filters, type Group, type Option } from './discovery'
import { EXPLORE_WORDS } from './explore-words'
import { CYCLE_WORDS } from './filter-cycle'
import {
  FILTER_SCREEN_WORDS as WORDS,
  SORT_FACET,
  clearAll,
} from './filter-facets'
import { FirstScreen } from './filter-first'
import {
  EXPLORE_FILTERS,
  clearPage,
  filterPage,
  pageOn,
  type FilterPage,
} from './filter-layout'
import type { FindOptions } from './filter-page'
import {
  DisplayPage,
  FilterPageScreen,
  type Posters,
} from './filter-page-screen'
import type { ViewNode } from './native-refs'
import { pageFrame } from './page-frame'
import type { ReadTags } from './tag-menu'
import { theme } from './theme'
import type { FilterDraft } from './title-search'
import { landFocus } from './tv-focus'
import { Button } from './ui/button'
import { Text as Words } from './ui/text'
import { focusRoom, PageFrameContext } from './use-landing'

// Filtros on the phone and the TV (#2770; #3177, D23 of #3166), as on the
// site: its first screen and its pages, each a route of its own over
// Explorar (`/explorar/filtros` and `/explorar/filtros/<filtro>`). Limpar
// stays in the header and the screen's one velvet, Ver N títulos, at the
// foot, live as she chooses. Voltar goes up one level (back.ts). The TV has
// the same two levels on the D-pad, with no Voltar (the remote's Back), and
// the focus lands back on what she left.

export type FilterScreenProps = {
  groups: readonly Group[]
  /** What Filtros opened with: the values on then are the first in view. */
  opened: Filters
  draft: FilterDraft
  /** The page open; none on the first screen. */
  facet?: string
  television: boolean
  /** How many titles the draft leaves: undefined while it is counted, null
   * when it cannot be. */
  total?: number | null
  /** A filter the count leaves out is on: the most it can be. */
  upTo?: boolean
  /** She has yet to exclude something on this device: the foot says how. */
  explain?: boolean
  /** The one order of the list, where she cannot choose it (#2970). */
  order?: string
  /** The size of Explorar's posters on this device, under the order. */
  posters?: Posters
  change: (filters: Filters, found?: readonly Option[]) => void
  /** Opens a page; `from`, what the TV's focus comes back to. */
  open: (page: string, from: string) => void
  back: () => void
  apply: () => void
  find: FindOptions
  /** Reads every tag in its group (#3371). */
  readTags?: ReadTags
}

export function FilterScreen(props: FilterScreenProps) {
  const { groups, draft, facet, television } = props
  const [frame] = useState(pageFrame)
  const { attach, scrolled } = frame
  const startRef = useRef<ViewNode>(null)
  const sort =
    facet === SORT_FACET ? groups.find((g) => g.key === facet) : undefined
  const page =
    facet === undefined
      ? undefined
      : filterPage(EXPLORE_FILTERS, groups, facet, draft.filters)
  return (
    <View className="flex-1 bg-canvas">
      <Header {...props} page={page} startRef={startRef} />
      <ScrollView
        // A new screen starts at its top.
        key={facet ?? ''}
        ref={attach}
        onScroll={scrolled}
        fadingEdgeLength={focusRoom}
        keyboardShouldPersistTaps="handled"
        style={{ flex: 1 }}
        contentContainerStyle={{
          paddingHorizontal: television
            ? theme.spacing.gutterWide
            : theme.spacing.gutter,
          paddingTop: 16,
          paddingBottom: theme.spacing.section,
          gap: theme.spacing.section,
        }}
      >
        <PageFrameContext value={frame}>
          {sort ? (
            <DisplayPage {...props} group={sort} />
          ) : page ? (
            <FilterPageScreen {...props} page={page} startRef={startRef} />
          ) : (
            <FirstScreen {...props} startRef={startRef} />
          )}
        </PageFrameContext>
      </ScrollView>
      <Foot {...props} page={page} />
    </View>
  )
}

/** The header: the way back on the phone, the title, and Limpar. */
function Header({
  page,
  startRef,
  ...props
}: FilterScreenProps & {
  page: FilterPage | undefined
  startRef: React.RefObject<ViewNode | null>
}) {
  const { facet, television, draft, change, back } = props
  const cleared = page
    ? pageOn(page, draft.filters) && clearPage(page, draft.filters)
    : anyOn(draft.filters) && clearAll(draft.filters)
  const { gutter, gutterWide } = theme.spacing
  return (
    <View
      className="min-h-14 flex-row items-center gap-2 border-b border-line py-1"
      style={
        television
          ? { paddingHorizontal: gutterWide, paddingTop: 20 }
          : { paddingLeft: 4, paddingRight: gutter }
      }
    >
      {!television && (
        <Button
          variant="quiet"
          focusable
          className="ml-0 w-[50px] items-center"
          accessibilityLabel={page ? WORDS.back : WORDS.close}
          onPress={back}
        >
          <Text
            accessible={false}
            maxFontSizeMultiplier={1.4}
            className={(page ? 'text-title-l' : 'text-title-m') + ' text-fg'}
          >
            {page ? '‹' : '✕'}
          </Text>
        </Button>
      )}
      <Text
        accessibilityRole="header"
        numberOfLines={1}
        maxFontSizeMultiplier={1.4}
        className={heading + ' min-w-0 flex-1'}
      >
        {facet === SORT_FACET
          ? EXPLORE_WORDS.display
          : (page?.title ?? WORDS.title)}
      </Text>
      <Button
        variant="quiet"
        focusable={!!cleared}
        disabled={!cleared}
        className="mr-[-9px]"
        onPress={() => {
          if (!cleared) return
          // Off, Limpar would drop the remote's focus.
          landFocus(television, startRef.current)
          change(cleared)
        }}
      >
        <Words
          maxFontSizeMultiplier={1.4}
          className={cleared ? 'text-brand-ink' : undefined}
        >
          {WORDS.clear}
        </Words>
      </Button>
    </View>
  )
}

/** Whether Limpar on the first screen has anything to take off. */
const anyOn = (filters: Filters) =>
  Object.keys(filters).length !== Object.keys(clearAll(filters)).length

/** The foot: the rule of the taps, until she knows it, and Ver N títulos. */
function Foot({
  television,
  total,
  upTo = false,
  explain = false,
  apply,
  page,
  facet,
  draft,
}: FilterScreenProps & { page: FilterPage | undefined }) {
  const cycles = page
    ? facet !== SORT_FACET && page.groups.some(excludeOf)
    : true
  const counting = total === undefined
  const empty = total === 0
  const words = counting ? 'Contando…' : WORDS.apply(total, draft.filters, upTo)
  return (
    <View
      className="gap-2 border-t border-line bg-raised px-gutter py-3"
      style={
        television ? { paddingHorizontal: theme.spacing.gutterWide } : undefined
      }
    >
      {explain && cycles && (
        <Text className="text-center text-caption text-fg-2">
          {television ? CYCLE_WORDS.remoteHint : CYCLE_WORDS.hint}
        </Text>
      )}
      <Button
        variant="primary"
        focusable
        className="min-h-[58px]"
        disabled={empty}
        accessibilityLabel={words}
        accessibilityState={{ disabled: empty, busy: counting }}
        onPress={apply}
      >
        {counting ? (
          <View className="h-4 w-40 rounded-xs bg-on-brand/25" />
        ) : (
          <Words className="text-center">{words}</Words>
        )}
      </Button>
    </View>
  )
}
