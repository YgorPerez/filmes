import { useRef, useState } from 'react'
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
  facetRows,
  facetValues,
  toggleRow,
  type ValueContext,
} from './filter-facets'
import { SearchField } from './search-field'
import type { FilterDraft } from './title-search'
import { Button } from './ui/button'
import { theme } from './theme'
import { pageFrame } from './page-frame'
import { focusRoom, PageFrameContext } from './use-landing'
import { Text as Words } from './ui/text'
import { Separator } from './ui/separator'
import { ToggleGroup, ToggleGroupItem } from './ui/toggle-group'

// The filters on the phone and the TV (#2770, spec #2709 D7): two full
// screens, each a route of its own over Explorar (`/explorar/filtros` and
// `/explorar/filtros/<faceta>`). The first lists the facets, each with a line
// of what it has on; a facet's screen has its values as chips, Incluir/
// Excluir, a field that narrows a long list or finds what a large one does
// not list (people, tags). Back goes up one level (back.ts). The foot keeps
// the screen's one velvet, Ver N títulos, live as she chooses, and a quiet
// Limpar for what the screen shows. The TV has the same two levels on the
// D-pad: no Voltar (the remote's Back), and the focus lands back on the
// facet she left.

export type FilterScreenProps = {
  groups: readonly Group[]
  draft: FilterDraft
  /** The facet open; none on the facets' screen. */
  facet?: string
  television: boolean
  /** How many titles the draft leaves; null while it is counted. */
  total: number | null
  /** A filter the count leaves out is on: the most it can be. */
  upTo?: boolean
  context: ValueContext
  change: (filters: Filters, found?: readonly Option[]) => void
  open: (facet: string) => void
  back: () => void
  apply: () => void
  find: (field: string, query: string) => Promise<Option[]>
}

export function FilterScreen(props: FilterScreenProps) {
  const { groups, facet, television, back, draft } = props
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
          {group?.title ?? WORDS.title}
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
          gap: 16,
          maxWidth: television ? 960 : undefined,
        }}
      >
        <PageFrameContext value={frame}>
          {group ? (
            <FacetPage {...props} group={group} />
          ) : (
            <Facets {...props} preferred={draft.last} />
          )}
        </PageFrameContext>
      </ScrollView>
      <Foot {...props} group={group} />
    </View>
  )
}

/** The first screen: a row per facet, its title and what is on. */
function Facets({
  groups,
  draft,
  television,
  change,
  open,
  preferred,
}: FilterScreenProps & { preferred?: string }) {
  const rows = facetRows(groups, draft.filters, draft.found)
  const focus = rows.some((row) => row.key === preferred)
    ? preferred
    : rows[0]?.key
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
                preferred={television && row.key === focus}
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
                hasTVPreferredFocus={television && row.key === focus}
                accessibilityLabel={
                  row.title + (row.summary ? ', ' + row.summary : '')
                }
                onPress={() => open(row.key)}
                className="flex-row items-center justify-between"
              >
                <View className="flex-1 gap-0.5">
                  <Text className={label}>{row.title}</Text>
                  {row.summary && (
                    <Text
                      numberOfLines={1}
                      className="text-caption text-brand-ink"
                    >
                      {row.summary}
                    </Text>
                  )}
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

/** A name without case nor accents, to match what she typed. */
const plain = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()

/** One facet's screen: Incluir/Excluir, its field, and every value. */
function FacetPage({
  group,
  draft,
  television,
  context,
  change,
  find,
}: FilterScreenProps & { group: Group }) {
  const [excluding, setExcluding] = useState(false)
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
      chooseValue(group, draft.filters, value, { ...context, excluding }),
      pressed && !draft.found.some((o) => o.value === value)
        ? [...draft.found, pressed]
        : undefined,
    )
  }
  return (
    <>
      {group.exclude && (
        <ToggleGroup
          type="single"
          value={excluding ? 'exclude' : 'include'}
          onValueChange={(value) => {
            if (value) setExcluding(value === 'exclude')
          }}
          accessibilityLabel={WORDS.selection}
        >
          <ToggleGroupItem
            value="include"
            accessibilityLabel={WORDS.include}
            hasTVPreferredFocus={television}
          >
            <Text className={excluding ? label : link}>{WORDS.include}</Text>
          </ToggleGroupItem>
          <ToggleGroupItem value="exclude" accessibilityLabel={WORDS.exclude}>
            <Text className={excluding ? link : label}>{WORDS.exclude}</Text>
          </ToggleGroupItem>
        </ToggleGroup>
      )}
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
      <View className="flex-row flex-wrap gap-2">
        {values.map((v, index) => (
          <Choice
            key={v.value}
            compact={!television}
            selected={v.state === 'include'}
            excluded={v.state === 'exclude'}
            preferred={television && !group.exclude && index === 0}
            onPress={() => press(v.value)}
            accessibilityLabel={
              v.state === 'exclude'
                ? v.label + ', excluído'
                : v.state === 'include'
                  ? v.label + ', incluído'
                  : v.label
            }
          >
            <Text
              className={
                v.state === 'exclude'
                  ? 'text-title-s text-on-excluded line-through'
                  : v.state === 'include'
                    ? link
                    : label
              }
            >
              {v.state === 'exclude' ? '⊘ ' : v.state === 'include' ? '✓ ' : ''}
              {v.label}
            </Text>
          </Choice>
        ))}
      </View>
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
      className="flex-row items-center gap-2 border-t border-line bg-raised px-gutter py-3"
      style={
        television ? { paddingHorizontal: theme.spacing.gutterWide } : undefined
      }
    >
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
  )
}
