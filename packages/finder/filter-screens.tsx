import { Fragment, useRef, useState } from 'react'
import { ScrollView, Text, View } from 'react-native'
import { Choice, label, link } from './access'
import { heading } from './cinema'
import type { Filters, Group, Option } from './discovery'
import {
  FILTER_SCREEN_WORDS as WORDS,
  NARROW_FROM,
  anyOn,
  chooseValue,
  clearAll,
  clearFacet,
  facetOn,
  facetValues,
  firstScreen,
  QUICK_FACETS,
  SORT_FACET,
  toggleRow,
  type FacetRow,
  type FacetValue,
  type ValueContext,
} from './filter-facets'
import { CYCLE_WORDS, type TriState } from './filter-cycle'
import {
  FILTER_WORDS,
  OPEN_VALUES,
  openValues,
  type FacetSummary,
} from './filter-navigation'
import { filtersOf, Seat } from './explore-chips'
import {
  EXPLORE_WORDS,
  type ExploreChoice,
  type ExploreQuickChip,
} from './explore-chrome'
import { SearchField } from './search-field'
import { TriSeat } from './tri-seat'
import type { FilterDraft } from './title-search'
import { Button } from './ui/button'
import { theme } from './theme'
import { pageFrame } from './page-frame'
import { focusRoom, PageFrameContext } from './use-landing'
import { Text as Words } from './ui/text'
import { Separator } from './ui/separator'
import { ToggleGroup, ToggleGroupItem } from './ui/toggle-group'
import {
  posterChoices,
  posterSizeOf,
  type PosterRoom,
  type PosterSize,
} from './poster-size'

// The filters on the phone and the TV (#2770, spec #2709 D7): two full
// screens, each a route of its own over Explorar (`/explorar/filtros` and
// `/explorar/filtros/<faceta>`). The first (#2969) opens on Rápidos,
// Nota mínima and Já vi written out (#3173), then the main facets as chips, then Mais filtros, a
// row per facet left with what it has on; a facet's screen has its values as chips, each press a
// step of the cycle (#2941: include, exclude, off), and a field that narrows
// a long list or finds what a large one does not list (people, tags). Back
// goes up one level (back.ts). The foot keeps the screen's one velvet, Ver N
// títulos, live as she chooses, the cycle's rule over it, and a quiet Limpar
// for what the screen shows. The TV has the same two levels on the
// D-pad: no Voltar (the remote's Back), and the focus lands back on the
// facet she left.

export type FilterScreenProps = {
  groups: readonly Group[]
  /** The row's quick chips, which Rápidos takes its own from (#2969). */
  quick?: readonly ExploreQuickChip[]
  draft: FilterDraft
  /** The facet open; none on the facets' screen. */
  facet?: string
  television: boolean
  /** How many titles the draft leaves; null while it is counted. */
  total: number | null
  /** A filter the count leaves out is on: the most it can be. */
  upTo?: boolean
  context: ValueContext
  /** The one order of the list, where she cannot choose it (#2970). */
  order?: string
  /** The size of Explorar's posters on this device, under the order. */
  posters?: {
    room: PosterRoom
    size: PosterSize
    choose: (size: PosterSize) => void
  }
  change: (filters: Filters, found?: readonly Option[]) => void
  /** Opens a facet; `from`, what the TV's focus comes back to. */
  open: (facet: string, from: string) => void
  back: () => void
  apply: () => void
  find: (field: string, query: string) => Promise<Option[]>
}

export function FilterScreen(props: FilterScreenProps) {
  const { groups, facet, television, back } = props
  const group =
    facet === undefined ? undefined : groups.find((g) => g.key === facet)
  const [frame] = useState(pageFrame)
  const { attach, scrolled } = frame
  return (
    <View className="flex-1 bg-canvas">
      <View
        className="flex-row items-center gap-2 border-b border-line px-gutter py-2"
        style={
          television
            ? { paddingHorizontal: theme.spacing.gutterWide, paddingTop: 28 }
            : undefined
        }
      >
        {!television && (
          <Choice quiet onPress={back}>
            <Text className={link}>{group ? WORDS.back : WORDS.close}</Text>
          </Choice>
        )}
        <Text accessibilityRole="header" className={heading}>
          {group?.key === SORT_FACET
            ? EXPLORE_WORDS.display
            : (group?.title ?? WORDS.title)}
        </Text>
      </View>
      <ScrollView
        // A new screen starts at its top.
        key={facet ?? ''}
        ref={attach}
        onScroll={scrolled}
        fadingEdgeLength={focusRoom}
        keyboardShouldPersistTaps="handled"
        style={{ flex: 1 }}
        contentContainerStyle={{
          padding: television ? theme.spacing.gutterWide : theme.spacing.gutter,
          paddingTop: television ? 24 : 16,
          gap: group && group.key !== SORT_FACET ? 16 : theme.spacing.section,
          maxWidth: television ? 960 : undefined,
        }}
      >
        <PageFrameContext value={frame}>
          {group?.key === SORT_FACET ? (
            <DisplayPage {...props} group={group} />
          ) : group ? (
            <FacetPage {...props} group={group} />
          ) : (
            <Facets {...props} />
          )}
        </PageFrameContext>
      </ScrollView>
      <Foot {...props} group={group} />
    </View>
  )
}

/** The first screen (#2969): Rápidos, the main facets open as chips, and
 * Mais filtros, a row per facet left. */
function Facets(props: FilterScreenProps) {
  const { groups, draft, quick, television, open, change } = props
  const screen = firstScreen(groups, draft.filters, draft.found, quick)
  // The TV comes back to what she left: a chip of Rápidos, an open facet's
  // Ver todos, or a row.
  const spots = [
    ...screen.quick.map((chip) => quickSpot(QUICK_FACETS[chip.id])),
    ...screen.main.map((group) => allSpot(group.key)),
    ...screen.rows.map((row) => row.key),
  ]
  const focus = spots.find((spot) => spot === draft.last) ?? spots[0]
  const starts = (spot: string) => television && spot === focus
  return (
    <>
      {screen.quick.length > 0 && (
        <View className="gap-2">
          <SectionHead title={EXPLORE_WORDS.quick} />
          <View className="flex-row flex-wrap gap-2">
            {screen.quick.map((chip) => {
              const facet = QUICK_FACETS[chip.id]
              if (chip.id === 'seen')
                return (
                  <SeenChoice
                    key={chip.id}
                    chip={chip}
                    preferred={starts(quickSpot(facet))}
                    change={(next) => change(filtersOf(next, draft.filters))}
                  />
                )
              return (
                <Seat
                  key={chip.id}
                  selected={chip.on}
                  preferred={starts(quickSpot(facet))}
                  label={chip.text}
                  onPress={() => open(facet, quickSpot(facet))}
                >
                  {chip.text} ›
                </Seat>
              )
            })}
          </View>
        </View>
      )}
      {screen.main.map((group) => (
        <OpenFacet
          key={group.key}
          {...props}
          group={group}
          preferred={starts(allSpot(group.key))}
        />
      ))}
      <View className="gap-2">
        <SectionHead
          title={EXPLORE_WORDS.moreFilters}
          note={screen.more > 0 ? FILTER_WORDS.moreOn(screen.more) : undefined}
        />
        <FacetRows {...props} rows={screen.rows} starts={starts} />
      </View>
    </>
  )
}

/** Já vi written out (#3173): Tanto faz, Já vi and Não vi, side by side. */
function SeenChoice({
  chip,
  preferred,
  change,
}: {
  chip: ExploreQuickChip
  preferred: boolean
  change: (next: ExploreChoice['next']) => void
}) {
  const on = chip.choices.find((choice) => choice.on)
  return (
    <ToggleGroup
      type="single"
      size="seat"
      aria-label={chip.name}
      value={on?.key ?? ''}
      // Pressing the one that is on takes it off.
      onValueChange={(key) => {
        const choice = chip.choices.find((each) => each.key === key) ?? on
        if (choice) change(choice.next)
      }}
    >
      {chip.choices.map((choice, i) => (
        <ToggleGroupItem
          key={choice.key}
          value={choice.key}
          hasTVPreferredFocus={preferred && i === 0}
          accessibilityLabel={
            `${choice.label}, ${chip.name}` + (choice.on ? ', ligado' : '')
          }
        >
          <Words>{(choice.on ? '✓ ' : '') + choice.label}</Words>
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  )
}

/** Where the TV's focus was: a chip of Rápidos, or an open facet. */
const quickSpot = (facet: string) => 'quick:' + facet
const allSpot = (facet: string) => 'all:' + facet

/** A section's title and, beside it, how many are on in it. */
function SectionHead({ title, note }: { title: string; note?: string }) {
  return (
    <View className="flex-row items-baseline gap-2">
      <Text accessibilityRole="header" className="text-title-s text-fg">
        {title}
      </Text>
      {note ? <Text className="text-caption text-fg-2">{note}</Text> : null}
    </View>
  )
}

/** A main facet, open on the first screen: its first values and the ones
 * on, and the way to all of them. */
function OpenFacet({
  group,
  preferred,
  ...props
}: FilterScreenProps & { group: Group; preferred: boolean }) {
  const { draft, context, change, open } = props
  const values = facetValues(group, draft.filters, draft.found)
  const count = (state: TriState) =>
    values.filter((v) => v.state === state).length
  const note = FILTER_WORDS.groupCount(count('include'), count('exclude'))
  return (
    <View className="gap-2">
      <SectionHead title={group.title} note={note} />
      <ValueChips
        values={openValues(values, (v) => v.state !== 'none')}
        press={(value) =>
          change(chooseValue(group, draft.filters, value, context))
        }
      />
      {values.length > OPEN_VALUES && (
        <View className="-mb-3 flex-row">
          <Choice
            quiet
            preferred={preferred}
            accessibilityLabel={
              FILTER_WORDS.showAll(values.length) + ', ' + group.title
            }
            onPress={() => open(group.key, allSpot(group.key))}
          >
            <Text className={link}>
              {FILTER_WORDS.showAll(values.length)} ›
            </Text>
          </Choice>
        </View>
      )}
    </View>
  )
}

/** The facets under Mais filtros: a row each, its title and what is on. */
function FacetRows({
  groups,
  draft,
  change,
  open,
  rows,
  starts,
}: FilterScreenProps & {
  rows: readonly FacetRow[]
  starts: (spot: string) => boolean
}) {
  return (
    <View>
      {rows.map((row, index) => {
        const group = groups.find((g) => g.key === row.key)
        return (
          <View key={row.key}>
            {index > 0 && <Separator className="bg-line" />}
            {row.toggle && group ? (
              <Choice
                quiet
                checked={row.on}
                preferred={starts(row.key)}
                onPress={() => change(toggleRow(group, draft.filters))}
              >
                <Text className={row.on ? link : label}>
                  {row.on ? '✓ ' : ''}
                  {row.title}
                </Text>
              </Choice>
            ) : (
              <Button
                variant="quiet"
                focusable
                hasTVPreferredFocus={starts(row.key)}
                accessibilityLabel={
                  row.title + (row.summary ? ', ' + row.summary.text : '')
                }
                onPress={() => open(row.key, row.key)}
                className="flex-row items-center justify-between"
              >
                <View className="flex-1 gap-0.5">
                  <Text className={label}>{row.title}</Text>
                  {row.summary && <Picks {...row.summary} />}
                </View>
                <Text className="text-title-m text-fg-2" accessible={false}>
                  ›
                </Text>
              </Button>
            )}
          </View>
        )
      })}
    </View>
  )
}

/** What is picked in a facet, the excluded struck through. */
function Picks({ picks, rest }: FacetSummary) {
  return (
    <Text numberOfLines={1} className="text-caption text-brand-ink">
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

/** A name without case nor accents, to match what she typed. */
const plain = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()

/** A facet's values as chips; `first`, the TV's focus starts on the
 * first. */
function ValueChips({
  values,
  press,
  first = false,
}: {
  values: readonly FacetValue[]
  press: (value: string) => void
  first?: boolean
}) {
  return (
    <View className="flex-row flex-wrap gap-2">
      {values.map((v, index) => (
        <TriSeat
          key={v.value}
          label={v.label}
          state={v.state}
          preferred={first && index === 0}
          onPress={() => press(v.value)}
        />
      ))}
    </View>
  )
}

/** "Ordenar e exibir" (#2942): the order, which waits for Ver N títulos as
 * any filter, and the size of the posters, which changes at once. */
function DisplayPage({
  group,
  draft,
  television,
  order,
  posters,
  change,
}: FilterScreenProps & { group: Group }) {
  const own = order && [{ value: '', label: order, state: 'include' as const }]
  return (
    <>
      <View className="gap-2">
        <SectionHead title={group.title} />
        <ValueChips
          values={own || facetValues(group, draft.filters)}
          press={(value) =>
            own || change(chooseValue(group, draft.filters, value))
          }
          first={television}
        />
      </View>
      {posters && (
        <View className="gap-2">
          <SectionHead title={EXPLORE_WORDS.perLine} />
          <ToggleGroup
            type="single"
            size="seat"
            value={posters.size}
            onValueChange={(size) => size && posters.choose(posterSizeOf(size))}
          >
            {posterChoices(posters.room).map(({ value, label }) => {
              const on = value === posters.size
              return (
                <ToggleGroupItem
                  key={value}
                  value={value}
                  accessibilityLabel={
                    `${label}, ${EXPLORE_WORDS.perLine}` +
                    (on ? ', ligado' : '')
                  }
                >
                  <Words>{(on ? '✓ ' : '') + label}</Words>
                </ToggleGroupItem>
              )
            })}
          </ToggleGroup>
        </View>
      )}
    </>
  )
}

/** One facet's screen: its field, and every value. */
function FacetPage({
  group,
  draft,
  television,
  context,
  change,
  find,
}: FilterScreenProps & { group: Group }) {
  const [narrow, setNarrow] = useState('')
  const lookup = useLookup(group, find)
  const found = [...draft.found, ...lookup.found]
  const asked = plain(narrow.trim())
  const values = facetValues(group, draft.filters, found).filter(
    (v) => !asked || plain(v.label).includes(asked),
  )
  const press = (value: string) => {
    const pressed = lookup.found.find((o) => o.value === value)
    change(
      chooseValue(group, draft.filters, value, context),
      pressed && !draft.found.some((o) => o.value === value)
        ? [...draft.found, pressed]
        : undefined,
    )
  }
  return (
    <>
      {group.lookup ? (
        <>
          <SearchField
            television={television}
            field={{
              label: group.title,
              placeholder: WORDS.findOptions,
              value: lookup.term,
              change: lookup.setTerm,
              search: lookup.submit,
            }}
          />
          <Choice onPress={() => lookup.submit()}>
            <Text className={label}>{WORDS.findOptions}</Text>
          </Choice>
          {lookup.notice && (
            <Text accessibilityRole="alert" className="text-body-m text-fg-2">
              {lookup.notice}
            </Text>
          )}
        </>
      ) : (
        group.options.length > NARROW_FROM && (
          <SearchField
            television={television}
            field={{
              label: WORDS.narrow(group.title),
              placeholder: WORDS.narrow(group.title),
              value: narrow,
              change: setNarrow,
              search: (text) => setNarrow(text ?? narrow),
            }}
          />
        )
      )}
      <ValueChips values={values} press={press} first={television} />
    </>
  )
}

/** A facet that finds its values (people, tags): ignores a slow answer
 * after a newer search. */
function useLookup(
  group: Group,
  find: (field: string, query: string) => Promise<Option[]>,
) {
  const [term, setTerm] = useState('')
  const [found, setFound] = useState<Option[]>([])
  const [notice, setNotice] = useState('')
  const generation = useRef(0)
  function submit(value = term) {
    const current = ++generation.current
    setNotice('')
    void find(group.key, value.trim()).then(
      (options) => {
        if (current !== generation.current) return
        setFound(options)
        if (!options.length) setNotice('Nenhuma opção encontrada.')
      },
      () => {
        if (current === generation.current)
          setNotice('Não foi possível buscar agora.')
      },
    )
  }
  return { term, setTerm, found, notice, submit }
}

/** The foot: Limpar what the screen shows, and Ver N títulos. */
function Foot({
  draft,
  television,
  total,
  upTo = false,
  context,
  change,
  apply,
  group,
}: FilterScreenProps & { group: Group | undefined }) {
  const on = group ? facetOn(group, draft.filters) : anyOn(draft.filters)
  const words = WORDS.apply(total, upTo)
  return (
    <View
      className="gap-2 border-t border-line bg-raised px-gutter py-3"
      style={
        television ? { paddingHorizontal: theme.spacing.gutterWide } : undefined
      }
    >
      {(!group || group.exclude) && (
        <Text className="text-center text-caption text-fg-2">
          {television ? CYCLE_WORDS.remoteHint : CYCLE_WORDS.hint}
        </Text>
      )}
      <View className="flex-row items-center gap-2">
        {on && (
          <Choice
            quiet
            onPress={() =>
              change(
                group
                  ? clearFacet(group, draft.filters, context)
                  : clearAll(draft.filters),
              )
            }
          >
            <Text className={link}>{WORDS.clear}</Text>
          </Choice>
        )}
        <View className="flex-1">
          <Button
            variant="primary"
            focusable
            disabled={total === 0}
            accessibilityLabel={total === null ? words + ', contando' : words}
            accessibilityState={{ disabled: total === 0, busy: total === null }}
            onPress={apply}
          >
            <Words>{words}</Words>
          </Button>
        </View>
      </View>
    </View>
  )
}
