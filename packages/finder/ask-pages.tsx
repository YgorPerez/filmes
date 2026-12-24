import { titleWord } from '@filmes/engine/title-word'
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { Text, View } from 'react-native'
import {
  ADJUST,
  DEFAULT_SIZE,
  MAX_CHILD_AGE,
  OFFER_WORDS,
  ONLY_MOODS,
  ONLY_OURS_WORDS,
  PANEL_WORDS,
  REQUEST_FIELDS,
  TAG_PICKER,
  ONLY_OURS_FIELD,
  UNSEEN_SHOWN,
} from './ask-fields'
import type { AskPageKey, AskView } from './ask-form'
import { refusalAt } from './ask-lines-view'
import { SeedGrid } from './ask-seeds'
import { ASK_FILM, askRefusal, EDIT_REQUEST } from './ask-words'
import { cn } from './cn'
import type { Group, Option } from './discovery'
import { CYCLE_WORDS } from './filter-cycle'
import type { FacetValue } from './filter-facets'
import {
  FILTER_LAYOUT_WORDS,
  namedValues,
  type FilterPage,
} from './filter-layout'
import { FilterPageScreen, Section } from './filter-page-screen'
import { LIST_FILTERS } from './filter-options'
import { ListRow, RowGroup, SectionTitle } from './page-parts'
import {
  flipped,
  isOn,
  listsPage,
  lookupField,
  moodValues,
  offerValues,
  onlyMoodsOn,
  panelOf,
  pressed,
  pressMood,
  ruleOptions,
  stepOf,
  withField,
  withOnlyMoods,
  withStep,
} from './request-guide'
import type { Film } from './screens'
import { SearchField } from './search-field'
import { tileLabel } from './seed-tiles'
import { TextField } from './text-field'
import { TriSeat } from './tri-seat'
import { Switch } from './ui/switch'

// The pages of O que assistir? and Editar o pedido on the phone and the TV
// (#3192, D28 of #3166): all of a line's choices, or a row's, each question
// under its heading, open as they are. A page has no other page in it.

export type PageView = AskView & {
  /** Whose taste may rule: the Presentes; none on Editar, whose Sessão
   * keeps its Regra. */
  people?: readonly Option[]
  write: (words: string) => void
  /** The Programas she may add to the request, on Editar. */
  presets?: readonly string[]
  choosePreset?: (preset: string | undefined) => void
}

type PageProps = { view: PageView }

/** Whether a refusal is about the field `name`: the TV's focus lands there. */
const refusedOn = ({ pages }: PageView, name: string) =>
  !!pages.refused?.code && askRefusal(pages.refused.code)?.field === name

/** Chips that are on or off, or one of them, under their question. */
function Chips({
  title,
  hint,
  values,
  press,
  preferred = false,
  wraps,
}: {
  title?: string
  hint?: string
  values: readonly FacetValue[]
  press: (value: string) => void
  /** The TV's focus lands on the first. */
  preferred?: boolean
  wraps?: boolean
}) {
  return (
    <Section title={title} hint={hint}>
      {values.map(({ value, label, state }, i) => (
        <TriSeat
          key={value}
          label={label}
          state={state}
          preferred={preferred && i === 0}
          wraps={wraps}
          onPress={() => press(value)}
        />
      ))}
    </Section>
  )
}

/** The chips of a filter of the request. */
function GroupChips({
  view,
  group,
  hint,
  preferred,
}: PageProps & { group: Group; hint?: string; preferred?: boolean }) {
  const { draft, set } = view
  const { filters, found } = draft
  return (
    <Chips
      title={group.title}
      hint={hint}
      values={namedValues(group, filters, found)}
      press={(value) => set(pressed(filters, group, value))}
      preferred={preferred}
    />
  )
}

/** A field she types under its question. */
function Typed({
  view,
  name,
  title,
  hint,
  numeric = false,
  part = false,
  limit,
  placeholder,
  change,
}: PageProps & {
  name: string
  title: string
  hint?: string
  numeric?: boolean
  /** One of a few fields side by side, under a question of their own. */
  part?: boolean
  limit: number
  placeholder?: string
  /** What else the field takes back. */
  change?: (filters: Record<string, string>) => Record<string, string>
}) {
  const { draft, set, tv } = view
  return (
    <View className={cn('gap-2', part && 'min-w-0 flex-1')}>
      {part ? (
        <Text className="text-caption text-fg-2">{title}</Text>
      ) : (
        <Label title={title} hint={hint} />
      )}
      <TextField
        label={title}
        // The heading says its name; the TV's closed field would be empty.
        placeholder={placeholder ?? (tv ? 'Digitar' : '')}
        television={tv}
        preferred={tv && refusedOn(view, name)}
        value={draft.filters[name] ?? ''}
        maxLength={limit}
        {...(numeric && { keyboardType: 'number-pad' as const })}
        onChangeText={(text) => {
          const next = withField(draft.filters, name, text)
          set(change && text ? change(next) : next)
        }}
      />
    </View>
  )
}

function Label({ title, hint }: { title: string; hint?: string }) {
  return (
    <View className="gap-1">
      <Text accessibilityRole="header" className="text-title-s text-fg">
        {title}
      </Text>
      {hint && <Text className="text-caption text-fg-2">{hint}</Text>}
    </View>
  )
}

const cycleHint = (tv: boolean) =>
  tv ? CYCLE_WORDS.remoteHint : CYCLE_WORDS.hint

function MoodPage({ view }: PageProps) {
  const { draft, guide, set, tv } = view
  const { filters } = draft
  const values = moodValues(guide, filters)
  const pulled = values.filter(({ state }) => state === 'include')
  const only = onlyMoodsOn(filters)
  const flip = () => set(withOnlyMoods(filters, !only))
  return (
    <>
      <Chips
        hint={cycleHint(tv)}
        values={values}
        press={(mood) => set(pressMood(guide, filters, mood))}
        preferred={tv}
      />
      {pulled.length > 0 && (
        <View className="flex-row items-center gap-3">
          <Switch
            focusable
            accessibilityLabel={ONLY_MOODS.title}
            checked={only}
            onCheckedChange={flip}
          />
          <View className="min-w-0 flex-1">
            <Text className="text-title-s text-fg">{ONLY_MOODS.title}</Text>
            <Text className="text-caption text-fg-2">
              {ONLY_MOODS.hint(pulled.map(({ label }) => label))}
            </Text>
          </View>
        </View>
      )}
    </>
  )
}

/** What a page of lists asks: its values, and a search of what is too large
 * to list. */
function Lists({
  view,
  page,
  hints = {},
  starts,
}: PageProps & {
  page: FilterPage
  hints?: Readonly<Record<string, string>>
  starts?: boolean
}) {
  const { access, chosen, draft, set, tv } = view
  const { filters } = draft
  const { lookup } = access
  const find = useCallback(
    (key: string, text: string) => lookup(chosen, lookupField(key), text),
    [lookup, chosen],
  )
  return (
    <FilterPageScreen
      page={page}
      draft={draft}
      television={tv}
      find={find}
      hints={hints}
      starts={starts}
      change={(next, found) =>
        // The offers go with the request's services, not with Explorar's.
        set(withField(next, 'oferta', filters.oferta), found)
      }
    />
  )
}

/** What the Catálogo has by what she typed, asked as she stops. */
function useTitles({ access, chosen }: PageView, text: string) {
  const [answer, setAnswer] = useState<{
    text: string
    films: readonly Film[] | null
  }>()
  const { search } = access
  useEffect(() => {
    if (text.length < 2) return
    const run = { active: true }
    const say = (films: readonly Film[] | null) => {
      if (run.active) setAnswer({ text, films })
    }
    const timer = setTimeout(
      () => void search(chosen, text).then(say, () => say(null)),
      300,
    )
    return () => {
      run.active = false
      clearTimeout(timer)
    }
  }, [search, chosen, text])
  return answer?.text === text ? answer : undefined
}

function SimilarPage({ view }: PageProps) {
  const { groups, seed, tv } = view
  const [typed, type] = useState('')
  const answer = useTitles(view, typed.trim())
  const films = answer?.films?.slice(0, 8) ?? []
  return (
    <>
      <View className="gap-3">
        <Label title={REQUEST_FIELDS.searchLabel} />
        <SearchField
          television={tv}
          preferred={tv && typed === ''}
          field={{
            label: REQUEST_FIELDS.searchLabel,
            placeholder: REQUEST_FIELDS.searchHint,
            value: typed,
            change: type,
            search: (text) => type(text ?? typed),
          }}
        />
        {answer && films.length === 0 && (
          <Text accessibilityRole="alert" className="text-body-m text-fg-2">
            {answer.films
              ? FILTER_LAYOUT_WORDS.noneFound(answer.text)
              : FILTER_LAYOUT_WORDS.searchFailed}
          </Text>
        )}
        {films.length > 0 && (
          <RowGroup>
            {films.map((film) => {
              const label = tileLabel({
                title: film.title,
                year: Number(film.year) || null,
              })
              return (
                <ListRow
                  key={film.id}
                  title={label}
                  // As every search says it (#3189).
                  detail={
                    film.anime || film.kind === 'show' ? titleWord(film) : null
                  }
                  mark="+"
                  onPress={() => {
                    if (
                      !view.draft.filters.parecido?.split(',').includes(film.id)
                    )
                      seed({ id: film.id, label })
                    type('')
                  }}
                />
              )
            })}
          </RowGroup>
        )}
      </View>
      <SeedGrid view={view} />
      <View className="gap-3">
        <Label title={ADJUST.people} hint={cycleHint(tv)} />
        <Lists
          view={view}
          starts={false}
          page={listsPage('parecido', [groups.people], LIST_FILTERS.findPerson)}
        />
      </View>
    </>
  )
}

function GenrePage({ view }: PageProps) {
  const { groups, tv } = view
  return (
    <Lists
      view={view}
      page={listsPage('genero', [groups.genres], null)}
      hints={{ [groups.genres.key]: cycleHint(tv) }}
    />
  )
}

function WherePage({ view }: PageProps) {
  const { draft, groups, set, tv } = view
  const { filters } = draft
  const ours = isOn(filters, ONLY_OURS_FIELD)
  return (
    <>
      <Chips
        values={[
          {
            value: ONLY_OURS_FIELD,
            label: ONLY_OURS_WORDS.chip,
            state: ours ? 'include' : 'none',
          },
        ]}
        press={() => set(flipped(filters, ONLY_OURS_FIELD))}
        preferred={tv && !refusedOn(view, 'servico')}
      />
      {ours && (
        <GroupChips
          view={view}
          group={groups.ours}
          hint={ONLY_OURS_WORDS.pickLead}
          preferred={tv && refusedOn(view, 'servico')}
        />
      )}
      <GroupChips
        view={view}
        group={groups.services}
        hint={LIST_FILTERS.servicesHint}
      />
      <Chips
        title={OFFER_WORDS.offers}
        hint={OFFER_WORDS.offersHint}
        values={offerValues(groups.offers, filters)}
        press={(offer) => set(pressed(filters, groups.offers, offer))}
      />
    </>
  )
}

/** The limits that are only on or off. */
const NIGHT = [
  [UNSEEN_SHOWN, REQUEST_FIELDS.unseen],
  ['sem-tristeza', REQUEST_FIELDS.noSad],
  ['sem-lento', REQUEST_FIELDS.noSlow],
  ['sem-violencia', REQUEST_FIELDS.noViolence],
] as const

const CHILD: Group = {
  key: 'crianca',
  title: REQUEST_FIELDS.child,
  options: Array.from({ length: MAX_CHILD_AGE + 1 }, (_, age) => ({
    value: String(age),
    label: age === 0 ? REQUEST_FIELDS.childNoAge : REQUEST_FIELDS.childAge(age),
  })),
}

/** On or off fields side by side. */
function Switches({
  view,
  fields,
  preferred,
}: PageProps & {
  fields: readonly (readonly [string, string])[]
  preferred?: boolean
}) {
  const { draft, set } = view
  return (
    <Chips
      values={fields.map(([value, label]) => ({
        value,
        label,
        state: isOn(draft.filters, value) ? 'include' : 'none',
      }))}
      press={(name) => set(flipped(draft.filters, name))}
      preferred={preferred}
    />
  )
}

function LimitsPage({ view }: PageProps) {
  const { groups, tv } = view
  const at = (name: string) => tv && refusedOn(view, name)
  const elsewhere = ['crianca', 'nota-minima', 'votos-minimos', 'duracao-min']
  return (
    <>
      <Switches
        view={view}
        fields={NIGHT}
        preferred={tv && !elsewhere.some(at)}
      />
      <GroupChips view={view} group={CHILD} preferred={at('crianca')} />
      <GroupChips
        view={view}
        group={groups.minRating}
        preferred={at('nota-minima')}
      />
      <GroupChips
        view={view}
        group={groups.minVotes}
        preferred={at('votos-minimos')}
      />
      <Typed
        view={view}
        name="duracao-min"
        title={REQUEST_FIELDS.minDuration}
        hint={REQUEST_FIELDS.durationHint}
        numeric
        limit={3}
      />
      <Typed
        view={view}
        name="gatilhos"
        title={REQUEST_FIELDS.triggers}
        hint={REQUEST_FIELDS.triggersHint}
        limit={400}
      />
      <Switches
        view={view}
        fields={[['so-das-listas', REQUEST_FIELDS.watchlistOnly]]}
      />
    </>
  )
}

const YEARS = ['desde', 'ate'] as const

/** The decades or the exact years, never both. */
function OriginPage({ view }: PageProps) {
  const { draft, groups, set, tv } = view
  const { filters, found } = draft
  const { decades } = groups
  const without = (
    from: Record<string, string>,
    names: readonly string[],
  ): Record<string, string> =>
    Object.fromEntries(
      Object.entries(from).filter(([name]) => !names.includes(name)),
    )
  const typedYear = (next: Record<string, string>) =>
    without(next, [decades.key, decades.exclude ?? ''])
  return (
    <>
      <Chips
        title={decades.title}
        hint={cycleHint(tv)}
        values={namedValues(decades, filters, found)}
        press={(decade) =>
          set(without(pressed(filters, decades, decade), YEARS))
        }
        preferred={tv && !refusedOn(view, 'desde')}
      />
      <View className="gap-3">
        <Label title={REQUEST_FIELDS.exactYear} />
        <View className="flex-row gap-3">
          <Typed
            part
            view={view}
            name="desde"
            title={REQUEST_FIELDS.since}
            placeholder={REQUEST_FIELDS.yearHint}
            numeric
            limit={4}
            change={typedYear}
          />
          <Typed
            part
            view={view}
            name="ate"
            title={REQUEST_FIELDS.until}
            placeholder={REQUEST_FIELDS.yearHint}
            numeric
            limit={4}
            change={typedYear}
          />
        </View>
      </View>
      <Lists
        view={view}
        starts={false}
        page={listsPage(
          'origem',
          groups.origin,
          'Buscar país, idioma, prêmio, saga ou estúdio',
        )}
      />
      <Switches view={view} fields={[['maior-nota', OFFER_WORDS.topRated]]} />
      <GroupChips
        view={view}
        group={groups.ageRating}
        hint={OFFER_WORDS.ageRatingHint}
      />
    </>
  )
}

function TagsPage({ view }: PageProps) {
  const { groups, tv } = view
  return (
    <Lists
      view={view}
      page={listsPage(
        'tags',
        [groups.tags, groups.onlyTags],
        LIST_FILTERS.findTag,
      )}
      hints={{
        [groups.tags.key]: tv ? TAG_PICKER.remoteStepHint : TAG_PICKER.stepHint,
        [groups.onlyTags.key]: cycleHint(tv),
      }}
    />
  )
}

/** One choice of a few, the default on when none is. */
function OneOf({
  view,
  name,
  title,
  hint,
  options,
  preferred,
}: PageProps & {
  name: string
  title: string
  hint?: string
  /** The first is the default, which the request leaves out. */
  options: readonly Option[]
  preferred?: boolean
}) {
  const { draft, set } = view
  const [first] = options
  const now = draft.filters[name] ?? first?.value
  return (
    <Chips
      wraps
      title={title}
      hint={hint}
      values={options.map((option) => ({
        ...option,
        state: option.value === now ? 'include' : 'none',
      }))}
      press={(value) =>
        set(
          withField(
            draft.filters,
            name,
            value === first?.value ? undefined : value,
          ),
        )
      }
      preferred={preferred}
    />
  )
}

function TuningPage({ view }: PageProps) {
  const { draft, guide, people, set, tv } = view
  const { filters } = draft
  const elsewhere = refusedOn(view, 'quantos') || refusedOn(view, 'regra')
  return (
    <>
      <SectionTitle>{ASK_FILM.tuning.panel}</SectionTitle>
      {panelOf(guide, filters).map((slider, i) => {
        const now = stepOf(filters, slider)
        return (
          <Chips
            key={slider.name}
            title={slider.label}
            values={slider.steps.map(({ label }, step) => ({
              value: String(step + 1),
              label:
                step + 1 === slider.defaultStep
                  ? `${label} · ${PANEL_WORDS.defaultStep}`
                  : label,
              state: step + 1 === now ? 'include' : 'none',
            }))}
            press={(step) => set(withStep(filters, slider, Number(step)))}
            preferred={tv && i === 0 && !elsewhere}
          />
        )
      })}
      <SectionTitle>{ASK_FILM.tuning.group}</SectionTitle>
      <Typed
        view={view}
        name="quantos"
        title={REQUEST_FIELDS.count}
        hint={REQUEST_FIELDS.countHint}
        placeholder={String(DEFAULT_SIZE)}
        numeric
        limit={2}
      />
      {people && (
        <OneOf
          view={view}
          name="regra"
          title={REQUEST_FIELDS.rule}
          options={ruleOptions(people)}
          preferred={tv && refusedOn(view, 'regra')}
        />
      )}
      <OneOf
        view={view}
        name="serie"
        title={REQUEST_FIELDS.seriesOrder}
        hint={REQUEST_FIELDS.seriesOrderLead}
        options={Object.entries(REQUEST_FIELDS.seriesOrders).map(
          ([value, label], i) => ({
            value,
            label:
              i === 0
                ? `${label} · ${REQUEST_FIELDS.seriesOrderDefault}`
                : label,
          }),
        )}
      />
    </>
  )
}

function WordsPage({ view }: PageProps) {
  const { choosePreset, preset, presets, tv, words, write } = view
  const editing = !!choosePreset
  const title = editing ? EDIT_REQUEST.words : ASK_FILM.words
  return (
    <>
      <View className="gap-2">
        <Label
          title={title}
          hint={editing ? EDIT_REQUEST.wordsHint : undefined}
        />
        <TextField
          label={title}
          placeholder={REQUEST_FIELDS.wordsPlaceholder}
          television={tv}
          preferred={tv}
          multiline
          maxLength={400}
          value={words}
          onChangeText={write}
        />
      </View>
      {choosePreset && !!presets?.length && (
        <Chips
          title={EDIT_REQUEST.preset}
          hint={EDIT_REQUEST.presetHint}
          values={presets.map((name) => ({
            value: name,
            label: name,
            state: name === preset ? 'include' : 'none',
          }))}
          press={(name) => choosePreset(name === preset ? undefined : name)}
        />
      )}
    </>
  )
}

const PAGES: Readonly<Record<AskPageKey, (props: PageProps) => ReactNode>> = {
  clima: MoodPage,
  parecido: SimilarPage,
  genero: GenrePage,
  onde: WherePage,
  limites: LimitsPage,
  origem: OriginPage,
  tags: TagsPage,
  ajuste: TuningPage,
  frase: WordsPage,
}

/** The title of a page: its line's question or its row's name. */
export const pageTitle = (page: AskPageKey) =>
  ({ ...ASK_FILM.lines, ...ASK_FILM.rows })[page]

/** The page open, with why the last send came back to it. */
export function AskPage({ page, view }: PageProps & { page: AskPageKey }) {
  const Page = PAGES[page]
  return (
    <>
      {refusalAt(view.pages.refused, page)}
      <Page view={view} />
    </>
  )
}
