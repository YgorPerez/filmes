import { useEffect, useState } from 'react'
import type { Filters, Group, Option } from './discovery'
import type { FacetValue } from './filter-facets'
import {
  FILTER_LAYOUT_WORDS as WORDS,
  namedValues,
  openingOrder,
  type FilterPage,
} from './filter-layout.ts'
import { OPEN_VALUES } from './filter-navigation.ts'

// A page of Filtros (#3176, #3177), read once for the site, the phone and
// the TV: every value of a filter, or of the filters a row holds. One field
// narrows what the page lists and finds what is too large to list (people,
// sagas, composers, studios, tags), over all of its filters at once. As on
// the first screen, a tap moves no chip. Client-safe.

/** How long the search waits after the last key. */
const SEARCH_DELAY = 250

export type FindOptions = (
  key: string,
  text: string,
) => Promise<readonly Option[]>

type Found = ReadonlyMap<string, readonly Option[]>
type Answer = {
  readonly text: string
  readonly found: Found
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
    const run = { active: true }
    const timer = setTimeout(async () => {
      const asked = keys.split(',')
      const answers = await Promise.allSettled(
        asked.map((key) => find(key, text)),
      )
      if (!run.active) return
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
      run.active = false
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

type Asked = {
  /** What she typed. */
  text: string
  /** What was on as she opened the page, or as the last answer came. */
  opened: Filters
  /** The names of the values on that no filter lists. */
  found: readonly Option[]
  answer?: Found
}

type PageSection = {
  readonly group: Group
  /** Its name is on the screen already: the page's title, or its only
   * chip. */
  readonly named: boolean
  readonly values: readonly FacetValue[]
}

/** The page's filters with something to show. */
export const pageSections = (
  { groups }: FilterPage,
  filters: Filters,
  asked: Asked,
): PageSection[] =>
  groups
    .map((group) => ({
      group,
      named:
        groups.length === 1 ||
        (group.options.length === 1 && group.options[0]?.label === group.title),
      values: sectionValues(group, filters, asked),
    }))
    .filter(({ values }) => values.length > 0)

/** A filter's values on its page: the ones on as it opened come first when
 * they are far down, and what she typed leaves the ones that have it. */
function sectionValues(
  group: Group,
  filters: Filters,
  { text, opened, found, answer }: Asked,
): readonly FacetValue[] {
  const asked = plain(text)
  const answered = answer?.get(group.key) ?? []
  const named: Group = { ...group, options: [...group.options, ...answered] }
  const now = namedValues(named, filters, found)
  const was = namedValues(named, opened, found)
  const stateOf = new Map(now.map(({ value, state }) => [value, state]))
  const matched = new Set(answered.map((option) => option.value))
  return openingOrder(was, (v) => v.state !== 'none', OPEN_VALUES)
    .filter(
      ({ value, label }) =>
        asked === '' || matched.has(value) || plain(label).includes(asked),
    )
    .map((each) => ({ ...each, state: stateOf.get(each.value) ?? 'none' }))
}

/** A page as she reads it: its field, what it says of the search, and its
 * filters. */
export function useFilterPage({
  page,
  filters,
  found,
  find,
}: {
  page: FilterPage
  filters: Filters
  /** The names of the values on that no filter lists. */
  found: readonly Option[]
  find: FindOptions
}) {
  const [typed, type] = useState('')
  const text = typed.trim()
  const answer = useAnswer(page.groups, text, find)
  const [kept, setKept] = useState({ answer, filters })
  if (kept.answer !== answer) setKept({ answer, filters })
  const sections = pageSections(page, filters, {
    text,
    opened: kept.filters,
    found,
    answer: answer?.found,
  })
  const lookup = page.groups.some((group) => group.lookup)
  const none =
    text !== '' && sections.length === 0 && (!lookup || answer !== undefined)
  const said = none ? WORDS.noneFound(text) : undefined
  return {
    typed,
    type,
    /** Why there is nothing to show; none with something. */
    notice: answer?.failed ? WORDS.searchFailed : said,
    sections,
  }
}
