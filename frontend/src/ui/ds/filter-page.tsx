import { useEffect, useState, type ReactNode } from 'react'
import type { Filters, Group, Option } from '@filmes/finder/discovery'
import type { FacetValue } from '@filmes/finder/filter-facets'
import {
  FILTER_LAYOUT_WORDS as WORDS,
  namedValues,
  openingOrder,
  type FilterPage,
} from '@filmes/finder/filter-layout'
import { OPEN_VALUES } from '@filmes/finder/filter-navigation'
import { TriChip } from './chip'
import { TextField } from './field'

// A page of Filtros (#3176): every value of a filter as chips, or of the filters a row holds, each under its heading.
// One field narrows what the page lists and finds what is too large to list (people, sagas, composers, studios, tags),
// over all of its filters at once. As on the first screen, a tap moves no chip.

/** How long the search waits after the last key. */
const SEARCH_DELAY = 250

export type FindOptions = (
  key: string,
  text: string,
) => Promise<readonly Option[]>

type Answer = {
  readonly text: string
  readonly found: ReadonlyMap<string, readonly Option[]>
  readonly failed: boolean
}

/** What the page's filters too large to list have by what she typed: none
 * under two letters. */
function useAnswer(groups: readonly Group[], text: string, find: FindOptions) {
  const [answer, setAnswer] = useState<Answer>()
  const keys = groups
    .filter((group) => group.lookup)
    .map((group) => group.key)
    .join(',')
  useEffect(() => {
    if (keys === '' || text.length < 2) return
    const stale = new AbortController()
    const timer = setTimeout(async () => {
      const asked = keys.split(',')
      const answers = await Promise.allSettled(
        asked.map((key) => find(key, text)),
      )
      if (stale.signal.aborted) return
      setAnswer({
        text,
        found: new Map(
          asked.map((key, i) => {
            const got = answers[i]
            return [key, got?.status === 'fulfilled' ? got.value : []]
          }),
        ),
        failed: answers.every((got) => got.status === 'rejected'),
      })
    }, SEARCH_DELAY)
    return () => {
      stale.abort()
      clearTimeout(timer)
    }
  }, [keys, text, find])
  return answer?.text === text ? answer : undefined
}

/** A name without case nor accents, to match what she typed. */
const plain = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()

/** Whether a name has what she typed, already plain. */
const says = (label: string, asked: string) => plain(label).includes(asked)

type PageProps = {
  page: FilterPage
  filters: Filters
  /** The names of the values on that no filter lists. */
  found: readonly Option[]
  /** A line under a filter's heading: a source, what counts. */
  hints: Readonly<Record<string, string>>
  onTap: (group: Group, value: string, option?: Option) => void
  find: FindOptions
}

export function FilterPageBody(props: PageProps) {
  const { page, find } = props
  const [typed, setTyped] = useState('')
  const text = typed.trim()
  const answer = useAnswer(page.groups, text, find)
  // What was on as she opened the page, or as the last answer came.
  const [kept, setKept] = useState({ answer, filters: props.filters })
  if (kept.answer !== answer) setKept({ answer, filters: props.filters })
  const sections = page.groups.map((group) => ({
    group,
    values: sectionValues(group, props, {
      asked: plain(text),
      opened: kept.filters,
      answer: answer?.found.get(group.key) ?? [],
    }),
  }))
  const lookup = page.groups.some((group) => group.lookup)
  const none =
    text !== '' &&
    sections.every(({ values }) => values.length === 0) &&
    (!lookup || answer !== undefined)
  return (
    <div className="flex flex-col gap-section">
      {page.search && (
        <TextField
          type="search"
          icon="search"
          label={page.search}
          hideLabel
          placeholder={page.search}
          value={typed}
          onChange={(event) => setTyped(event.target.value)}
        />
      )}
      {(none || answer?.failed) && (
        <p role="status" className="text-body-m text-fg-2">
          {answer?.failed ? WORDS.searchFailed : WORDS.noneFound(text)}
        </p>
      )}
      {sections.map(
        ({ group, values }) =>
          values.length > 0 && (
            <Section
              key={group.key}
              title={group.title}
              named={
                page.groups.length === 1 ||
                (group.options.length === 1 &&
                  group.options[0]?.label === group.title)
              }
              hint={props.hints[group.key]}
            >
              {values.map(({ value, label, state }) => (
                <TriChip
                  key={value}
                  label={label}
                  state={state}
                  onCycle={() =>
                    props.onTap(
                      group,
                      value,
                      group.lookup ? { value, label } : undefined,
                    )
                  }
                />
              ))}
            </Section>
          ),
      )}
    </div>
  )
}

/** A filter's values on its page: the ones on as it opened come first when
 * they are far down, and what she typed leaves the ones that have it. */
function sectionValues(
  group: Group,
  { filters, found }: Pick<PageProps, 'filters' | 'found'>,
  {
    asked,
    opened,
    answer,
  }: { asked: string; opened: Filters; answer: readonly Option[] },
): readonly FacetValue[] {
  const named: Group = { ...group, options: [...group.options, ...answer] }
  const now = namedValues(named, filters, found)
  const was = namedValues(named, opened, found)
  const stateOf = new Map(now.map(({ value, state }) => [value, state]))
  const found_ = new Set(answer.map((option) => option.value))
  return openingOrder(was, (v) => v.state !== 'none', OPEN_VALUES)
    .filter(
      ({ value, label }) =>
        asked === '' || found_.has(value) || says(label, asked),
    )
    .map((each) => ({ ...each, state: stateOf.get(each.value) ?? 'none' }))
}

function Section({
  title,
  named,
  hint,
  children,
}: {
  title: string
  /** Its name is on the screen already: the page's title, or its only
   * chip. */
  named: boolean
  hint?: string
  children: ReactNode
}) {
  return (
    <fieldset className="m-0 min-w-0 border-0 p-0">
      <legend className={named ? 'sr-only' : 'mb-2 p-0 text-title-s text-fg'}>
        {title}
      </legend>
      {hint && <p className="mb-3 text-caption text-fg-2">{hint}</p>}
      <div className="flex flex-wrap gap-2">{children}</div>
    </fieldset>
  )
}
