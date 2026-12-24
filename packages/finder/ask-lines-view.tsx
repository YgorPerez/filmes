import { useState, type ReactNode } from 'react'
import { Text, View } from 'react-native'
import { ONLY_OURS_FIELD, ONLY_OURS_WORDS } from './ask-fields'
import type { AskPageKey, AskView, Refused } from './ask-form'
import { SeedLine } from './ask-seeds'
import {
  ANIME_KINDS,
  ASK_FILM,
  ASK_KINDS,
  ASK_REFUSALS,
  ASK_ROWS,
  askRefusal,
  minutesOf,
  TIME_CHIPS,
  timeOf,
  type AskLine,
  type AskPlace,
} from './ask-words'
import type { Filters, Group } from './discovery'
import { CYCLE_WORDS } from './filter-cycle'
import type { FacetValue } from './filter-facets'
import { namedValues, summaryOn } from './filter-layout'
import { FilterLine, LineHead } from './filter-line'
import {
  isOn,
  flipped,
  moodValues,
  pressed,
  pressMood,
  saidOf,
  withField,
} from './request-guide'
import { Chevron } from './mark-glyph'
import { Failed } from './social-parts'
import { TextField } from './text-field'
import { TriSeat } from './tri-seat'
import { Button } from './ui/button'
import { Separator } from './ui/separator'
import { Text as Words } from './ui/text'

// O que assistir?'s first screen on the phone and the TV (#3192, D28 of
// #3166), in the site's order (`ask-words.ts`): a line of chips for each
// question, then the rows of Mais ajustes with what each holds.

const saysOf = (code: string) =>
  (ASK_REFUSALS as Readonly<Record<string, string>>)[code] ??
  'Confira este campo.'

/** What a refusal says of `place`; nothing when it is about another. */
export function refusalAt(refused: Refused | undefined, place: AskPlace) {
  const code = refused?.code
  return code && askRefusal(code)?.place === place ? (
    <Failed>{saysOf(code)}</Failed>
  ) : null
}

/** A line whose chips are all in view, under its question. */
export function PlainLine({
  title,
  children,
}: {
  title: string
  children: ReactNode
}) {
  return (
    <View className="gap-1.5">
      <LineHead title={title} />
      <View className="flex-row flex-wrap gap-2">{children}</View>
    </View>
  )
}

/** One choice of a few, always one of them on. */
function Kinds({
  title,
  kinds,
  chosen,
  choose,
}: {
  title: string
  kinds: readonly { value: string; label: string }[]
  chosen: string
  choose: (kind: string) => void
}) {
  return (
    <PlainLine title={title}>
      {kinds.map(({ value, label }) => (
        <TriSeat
          key={value}
          label={label}
          state={value === chosen ? 'include' : 'none'}
          onPress={() => choose(value)}
        />
      ))}
    </PlainLine>
  )
}

/** Filme, Série or Anime; Anime asks once more, Série or Filme (#3190). */
export function KindLines({
  filters,
  set,
}: {
  filters: Filters
  set: (filters: Filters) => void
}) {
  const chosen = filters.tipo ?? 'filme'
  return (
    <>
      <Kinds
        title={ASK_FILM.lines.tipo}
        kinds={ASK_KINDS}
        chosen={chosen}
        choose={(kind) => set(withField(filters, 'tipo', kind))}
      />
      {chosen === 'anime' && (
        <Kinds
          title={ASK_FILM.animeKind}
          kinds={ANIME_KINDS}
          chosen={filters.anime ?? 'serie'}
          choose={(kind) => set(withField(filters, 'anime', kind))}
        />
      )}
    </>
  )
}

/** The longest time: a chip for the common answers, or typed. */
export function TimeLine({
  tv,
  filters,
  set,
  refused,
}: {
  tv: boolean
  filters: Filters
  set: (filters: Filters) => void
  refused?: Refused
}) {
  const now = filters.duracao
  // A time no chip says comes typed.
  const [typed, type] = useState(() =>
    now && !TIME_CHIPS.some(({ minutes }) => minutes === now)
      ? (timeOf(Number(now)) ?? now)
      : undefined,
  )
  const pick = (minutes: string | undefined) =>
    set(withField(filters, 'duracao', minutes))
  return (
    <View className="gap-2">
      <PlainLine title={ASK_FILM.lines.tempo}>
        {TIME_CHIPS.map(({ minutes, label }) => {
          const on = typed === undefined && now === minutes
          return (
            <TriSeat
              key={minutes}
              label={label}
              state={on ? 'include' : 'none'}
              onPress={() => {
                type(undefined)
                pick(on ? undefined : minutes)
              }}
            />
          )
        })}
        <TriSeat
          label={ASK_FILM.otherTime}
          state={typed === undefined ? 'none' : 'include'}
          onPress={() => {
            type(typed === undefined ? '' : undefined)
            pick(undefined)
          }}
        />
      </PlainLine>
      {typed !== undefined && (
        <>
          <TextField
            label={ASK_FILM.otherTimeField}
            television={tv}
            value={typed}
            onChangeText={(text) => {
              type(text)
              pick(minutesOf(text)?.toString())
            }}
            maxLength={20}
          />
          <Text className="text-caption text-fg-2">
            {now ? `Até ${timeOf(Number(now)) ?? now}` : ASK_FILM.otherTimeHint}
          </Text>
        </>
      )}
      {refusalAt(refused, 'tempo')}
    </View>
  )
}

type Openable = Extract<AskLine, AskPageKey>

/** A line of chips with a page of its own. */
function Line({
  view,
  place,
  values,
  press,
  note,
  always = false,
  first = false,
}: {
  view: AskView
  place: Openable
  values: readonly FacetValue[]
  press: (value: string) => void
  /** What is on in the page and not on the line. */
  note?: (inView: (value: string) => boolean) => string | undefined
  /** The page has more than the values. */
  always?: boolean
  first?: boolean
}) {
  const { pages, tv } = view
  const [opened] = useState(
    () =>
      new Set(
        values.flatMap(({ value, state }) => (state === 'none' ? [] : [value])),
      ),
  )
  return (
    <FilterLine
      title={ASK_FILM.lines[place]}
      values={values}
      opened={opened}
      television={tv}
      leaves
      note={
        note ??
        ((inView) =>
          values
            .filter(({ value, state }) => state !== 'none' && !inView(value))
            .map(({ label, state }) =>
              state === 'exclude' ? `sem ${label}` : label,
            )
            .join(', ') || undefined)
      }
      press={press}
      first={first}
      all={{
        open: () => pages.open(place),
        always,
        preferred: tv && pages.last === place,
      }}
    />
  )
}

/** What `groups` have on, beside a line's title. */
const noteOf =
  ({ draft }: AskView, groups: readonly Group[]) =>
  (inView: (value: string) => boolean) =>
    summaryOn(groups, draft.filters, draft.found, inView)?.text

export function MoodLine({
  view,
  first = false,
}: {
  view: AskView
  /** The TV's focus starts on it. */
  first?: boolean
}) {
  const { draft, guide, set, tv } = view
  const values = moodValues(guide, draft.filters)
  return (
    <View className="gap-2">
      <Line
        view={view}
        first={first}
        place="clima"
        values={values}
        press={(mood) => set(pressMood(guide, draft.filters, mood))}
        // Its page has Só esses climas once one pulls.
        always={values.some(({ state }) => state === 'include')}
      />
      <Text className="text-caption text-fg-2">
        {tv ? CYCLE_WORDS.remoteHint : CYCLE_WORDS.hint}
      </Text>
    </View>
  )
}

/** Parecido com: the covers, and its search on its page. */
function SimilarLine({ view }: { view: AskView }) {
  const { groups, pages, tv } = view
  const title = ASK_FILM.lines.parecido
  const open = () => pages.open('parecido')
  const note = noteOf(view, [groups.people])(() => false)
  return (
    <View className="gap-1.5">
      <LineHead
        title={title}
        note={note}
        all={ASK_FILM.search}
        onAll={tv ? undefined : open}
      />
      {tv && (
        <View className="flex-row pb-1">
          <Button
            size="seat"
            focusable
            hasTVPreferredFocus={pages.last === 'parecido'}
            accessibilityLabel={`${ASK_FILM.search}, ${title}`}
            onPress={open}
            className="flex-row items-center gap-2"
          >
            <Words>{ASK_FILM.search}</Words>
            <Chevron to="right" />
          </Button>
        </View>
      )}
      <SeedLine view={view} />
    </View>
  )
}

/** Só o que temos, then the services. With none marked, the chip opens
 * the page that has them. */
function WhereLine({ view }: { view: AskView }) {
  const { draft, groups, pages, set } = view
  const { filters, found } = draft
  const ours = isOn(filters, ONLY_OURS_FIELD)
  return (
    <Line
      view={view}
      place="onde"
      values={[
        {
          value: ONLY_OURS_FIELD,
          label: ONLY_OURS_WORDS.chip,
          state: ours ? 'include' : 'none',
        },
        ...namedValues(groups.services, filters, found),
      ]}
      press={(value) => {
        if (value !== ONLY_OURS_FIELD)
          return set(pressed(filters, groups.services, value))
        set(flipped(filters, ONLY_OURS_FIELD))
        if (!ours && !filters.servico) pages.open('onde')
      }}
      always
    />
  )
}

/** The questions her taste answers, and the rows. */
export function TasteLines({ view }: { view: AskView }) {
  const { draft, groups, set } = view
  const { filters, found } = draft
  return (
    <>
      <SimilarLine view={view} />
      <Line
        view={view}
        place="genero"
        values={namedValues(groups.genres, filters, found)}
        note={noteOf(view, [groups.genres])}
        press={(genre) => set(pressed(filters, groups.genres, genre))}
      />
      <WhereLine view={view} />
      <Rows view={view} />
    </>
  )
}

function Rows({ view }: { view: AskView }) {
  const { draft, guide, pages, tv, words } = view
  const { rows } = saidOf(guide, draft, words, view.preset)
  return (
    <View className="pt-2">
      <Text
        accessibilityRole="header"
        className="pb-1 text-control-s text-fg-2"
      >
        {ASK_FILM.more}
      </Text>
      {ASK_ROWS.map((row, i) => (
        <View key={row}>
          {i > 0 && <Separator className="bg-line" />}
          <Button
            variant="quiet"
            focusable
            hasTVPreferredFocus={tv && pages.last === row}
            accessibilityLabel={
              ASK_FILM.rows[row] + (rows[row] ? ', ' + rows[row] : '')
            }
            onPress={() => pages.open(row)}
            className="mr-[-9px] flex-row items-center gap-3"
          >
            <View className="flex-1 flex-row flex-wrap items-center gap-x-3">
              <Text className="text-title-s text-fg">{ASK_FILM.rows[row]}</Text>
              {rows[row] && (
                <Text
                  numberOfLines={1}
                  className="min-w-0 shrink grow basis-24 text-right text-body-m text-brand-ink"
                >
                  {rows[row]}
                </Text>
              )}
            </View>
            <Chevron to="right" />
          </Button>
        </View>
      ))}
    </View>
  )
}
