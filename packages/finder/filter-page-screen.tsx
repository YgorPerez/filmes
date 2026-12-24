import { useState, type Ref } from 'react'
import { Text, View } from 'react-native'
import { pick, type Filters, type Group, type Option } from './discovery'
import { EXPLORE_WORDS } from './explore-words'
import { facetValues, type FacetValue } from './filter-facets'
import {
  FILTER_HINTS,
  FILTER_LAYOUT_WORDS,
  type FilterPage,
} from './filter-layout'
import { useFilterPage, type FindOptions } from './filter-page'
import { chipSpot } from './filter-first'
import type { ViewNode } from './native-refs'
import {
  posterChoices,
  posterSizeOf,
  type PosterRoom,
  type PosterSize,
} from './poster-size'
import { SearchField } from './search-field'
import type { FilterDraft } from './title-search'
import { TriSeat } from './tri-seat'
import type { ReadTags } from './tag-menu'
import { Button } from './ui/button'
import { Skeleton } from './ui/skeleton'
import { Text as Words } from './ui/text'
import { ToggleGroup, ToggleGroupItem } from './ui/toggle-group'

// The pages of Filtros on the phone and the TV (#3177, D23 of #3166): every
// value of a filter as chips, or of the filters a row holds, each under its
// heading, as `filter-page.ts` reads them; and "Ordenar e exibir" (#2942).

type PageProps = {
  draft: FilterDraft
  television: boolean
  change: (filters: Filters, found?: readonly Option[]) => void
}

export function FilterPageScreen({
  page,
  draft,
  television,
  change,
  find,
  readTags,
  startRef,
  hints = FILTER_HINTS,
  starts = true,
}: PageProps & {
  page: FilterPage
  find: FindOptions
  /** Reads every tag in its group (#3371). */
  readTags?: ReadTags
  /** What a filter says under its heading, by its key. */
  hints?: Readonly<Record<string, string>>
  /** The TV's focus lands here as the page opens. */
  starts?: boolean
  /** The first chip, where Limpar leaves the TV's focus. */
  startRef?: Ref<ViewNode>
}) {
  const { filters, found } = draft
  const { typed, type, notice, shape, sections } = useFilterPage({
    page,
    filters,
    found,
    find,
    readTags,
    television,
  })
  const spots = sections.flatMap(({ key, values }) =>
    values.map(({ value }) => chipSpot(key, value)),
  )
  // Where the TV's focus lands as the page opens; a search moves no focus.
  const [landing, setLanding] = useState(
    television && starts ? spots[0] : undefined,
  )
  const press = (group: Group, { value, label }: FacetValue) =>
    change(
      pick(filters, group, value),
      group.lookup && !found.some((each) => each.value === value)
        ? [...found, { value, label }]
        : undefined,
    )
  return (
    <>
      {page.search && (
        <SearchField
          television={television}
          preferred={
            television && starts && landing === undefined && typed === ''
          }
          field={{
            label: page.search,
            placeholder: page.search,
            value: typed,
            change: (text) => {
              setLanding(undefined)
              type(text)
            },
            search: (text) => type(text ?? typed),
          }}
        />
      )}
      {sections.map(({ key, group, values, more, ...section }) => (
        <Section
          key={key}
          title={section.named ? undefined : section.title}
          under={section.under}
          letters={section.letters}
          hint={section.hint ?? hints[group.key]}
        >
          {values.map((each) => {
            const spot = chipSpot(key, each.value)
            return (
              <TriSeat
                key={each.value}
                ref={spot === spots[0] ? startRef : undefined}
                label={each.label}
                state={each.state}
                preferred={
                  spot === landing ||
                  (television && each.value === section.fresh)
                }
                onPress={() => press(group, each)}
              />
            )
          })}
          {/* The button that asked stays, with the focus, until they come. */}
          {more && (
            <Button
              variant="quiet"
              size="seat"
              focusable
              accessibilityLabel={more.name}
              onPress={more.press}
            >
              <Words>{more.label}</Words>
            </Button>
          )}
          {section.searching && <SearchingChips />}
        </Section>
      ))}
      {shape && (
        <View className="gap-3">
          {shape.headed && <Skeleton className="h-5 w-32 rounded-xs" />}
          <View className="flex-row flex-wrap gap-2">
            <SearchingChips />
          </View>
        </View>
      )}
      {notice && (
        <Text accessibilityRole="alert" className="text-body-m text-fg-2">
          {notice}
        </Text>
      )}
    </>
  )
}

/** The chips of a search on its way, as tall as the ones it brings. The
 * reader hears it once, from the first. */
function SearchingChips() {
  return ['w-24', 'w-32', 'w-20', 'w-28'].map((width, i) => (
    <Skeleton
      key={width}
      className={'h-11 rounded-t-md rounded-b-[5px] ' + width}
      {...(i === 0 && {
        accessible: true,
        accessibilityLabel: FILTER_LAYOUT_WORDS.searching,
        accessibilityLiveRegion: 'polite' as const,
      })}
    />
  ))
}

export function Section({
  title,
  under,
  hint,
  letters,
  children,
}: {
  title?: string
  /** The filter a letter's part is of: the reader hears both. */
  under?: string
  hint?: string
  /** The TV's letters, over the values of the one on. */
  letters?: ReturnType<typeof useFilterPage>['sections'][number]['letters']
  children: React.ReactNode
}) {
  return (
    <View className="gap-3">
      {(title || hint) && (
        <View className="gap-1">
          {title && (
            <Text
              accessibilityRole="header"
              accessibilityLabel={under && `${under}, ${title}`}
              className={
                under ? 'text-control-s text-fg-2' : 'text-title-s text-fg'
              }
            >
              {title}
            </Text>
          )}
          {hint && <Text className="text-caption text-fg-2">{hint}</Text>}
        </View>
      )}
      {letters && (
        <View className="flex-row flex-wrap gap-2">
          {letters.map(({ letter, on, starts, press }) => (
            <Button
              key={letter}
              selected={on}
              size="seat"
              focusable
              hasTVPreferredFocus={starts}
              accessibilityState={{ selected: on }}
              accessibilityLabel={FILTER_LAYOUT_WORDS.letterOf(
                letter,
                under ?? '',
              )}
              onPress={press}
            >
              <Words>{letter}</Words>
            </Button>
          ))}
        </View>
      )}
      <View className="flex-row flex-wrap gap-2">{children}</View>
    </View>
  )
}

export type Posters = {
  room: PosterRoom
  size: PosterSize
  choose: (size: PosterSize) => void
}

/** "Ordenar e exibir" (#2942): the order, which waits for Ver N títulos as
 * any filter, and the size of the posters, which changes at once. */
export function DisplayPage({
  group,
  draft,
  television,
  order,
  posters,
  change,
}: PageProps & {
  group: Group
  /** The one order of the list, where she cannot choose it (#2970). */
  order?: string
  posters?: Posters
}) {
  const own = order && [{ value: '', label: order, state: 'include' as const }]
  return (
    <>
      <Section title={group.title}>
        {(own || facetValues(group, draft.filters)).map(
          ({ value, label, state }, i) => (
            <TriSeat
              key={value}
              label={label}
              state={state}
              preferred={television && i === 0}
              onPress={() => own || change(pick(draft.filters, group, value))}
            />
          ),
        )}
      </Section>
      {posters && (
        <Section title={EXPLORE_WORDS.perLine}>
          <PosterSizes {...posters} />
        </Section>
      )}
    </>
  )
}

function PosterSizes({ room, size, choose }: Posters) {
  return (
    <ToggleGroup
      type="single"
      size="seat"
      value={size}
      onValueChange={(next) => next && choose(posterSizeOf(next))}
    >
      {posterChoices(room).map(({ value, label }) => {
        const on = value === size
        return (
          <ToggleGroupItem
            key={value}
            value={value}
            accessibilityLabel={
              `${label}, ${EXPLORE_WORDS.perLine}` + (on ? ', ligado' : '')
            }
          >
            <Words>{(on ? '✓ ' : '') + label}</Words>
          </ToggleGroupItem>
        )
      })}
    </ToggleGroup>
  )
}
