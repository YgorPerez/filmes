import { useState } from 'react'
import type { Filters, Group, Option } from './discovery'
import type { FacetValue } from './filter-facets'
import {
  FILTER_LAYOUT_WORDS as WORDS,
  namedValues,
  openingOrder,
  type FilterPage,
} from './filter-layout.ts'
import { OPEN_VALUES } from './filter-navigation.ts'
import { GALLERY_PARAMS } from './filter-fields.ts'
import { useTagMenu, type MenuPart, type ReadTags } from './tag-menu.ts'
import { searchNotice, useTypedSearch } from './typed-search.ts'

// A page of Filtros (#3176, #3177), read once for the site, the phone and
// the TV: every value of a filter, or of the filters a row holds. One field
// narrows what the page lists and finds what is too large to list (people,
// sagas, composers, studios, tags), over all of its filters at once. As on
// the first screen, a tap moves no chip. Client-safe.

export type FindOptions = (
  key: string,
  text: string,
  /** What is on, for a filter that finds only what has a title under it. */
  filters?: Filters,
) => Promise<readonly Option[]>

const TAGS = GALLERY_PARAMS.tags.include

type Found = ReadonlyMap<string, readonly Option[]>

/** Asks for `text` in each filter of `keys`. One that could not be asked
 * leaves what the others found; with nothing found, the search failed. */
async function findIn(
  keys: readonly string[],
  text: string,
  filters: Filters,
  find: FindOptions,
): Promise<Found> {
  const answers = await Promise.allSettled(
    keys.map((key) => find(key, text, filters)),
  )
  const found = new Map(
    answers.map((got, i) => [
      keys[i]!,
      got.status === 'fulfilled' ? got.value : [],
    ]),
  )
  const lost = answers.some((got) => got.status === 'rejected')
  if (lost && [...found.values()].every((options) => options.length === 0))
    throw new Error('Not every filter answered')
  return found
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
  readonly key: string
  readonly group: Group
  readonly title: string
  /** A line under its heading. */
  readonly hint?: string
  /** How many values it leaves for its button. */
  readonly rest?: number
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
      key: group.key,
      group,
      title: group.title,
      named:
        groups.length === 1 ||
        (group.options.length === 1 && group.options[0]?.label === group.title),
      values: sectionValues(group, filters, asked),
    }))
    .filter(({ values }) => values.length > 0)

/** A filter in parts, each under its own heading, the first with what was on
 * as the page opened. */
export const partSections = (
  group: Group,
  parts: readonly MenuPart[],
  filters: Filters,
  { opened, found }: Pick<Asked, 'opened' | 'found'>,
): PageSection[] => {
  // One on that is not among the first goes by the name its group has.
  const names = [...found, ...parts.flatMap(({ options }) => options)]
  return parts
    .map(({ options, ...part }, i): PageSection => {
      const own = { ...group, options: [...options] }
      const listed = new Set(options.map(({ value }) => value))
      return {
        ...part,
        group,
        named: false,
        values:
          i === 0
            ? sectionValues(own, filters, { text: '', opened, found: names })
            : namedValues(own, filters, []).filter((v) => listed.has(v.value)),
      }
    })
    .filter(({ values }) => values.length > 0)
}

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

/** The page's filters as a search goes over them: once the server said which
 * tags have a title, of the page's own only those answer. */
const searchable = (
  page: FilterPage,
  parts: readonly MenuPart[] | undefined,
): FilterPage => {
  if (!parts) return page
  const options = new Map(
    parts.flatMap((part) => part.options.map((o) => [o.value, o] as const)),
  )
  return {
    ...page,
    groups: page.groups.map((group) =>
      group.key === TAGS ? { ...group, options: [...options.values()] } : group,
    ),
  }
}

const tagsNotice = (
  { failed, loading }: { failed: boolean; loading: boolean },
  shown: number,
) =>
  failed ? WORDS.tagsFailed : !loading && shown === 0 ? WORDS.noTags : undefined

/** A page as she reads it: its field, what it says of the search, and its
 * filters. */
export function useFilterPage({
  page,
  filters,
  found,
  find,
  readTags,
  television = false,
}: {
  page: FilterPage
  filters: Filters
  /** The names of the values on that no filter lists. */
  found: readonly Option[]
  find: FindOptions
  /** Reads every tag in its group; without it, the page has the tags of its
   * filter alone. */
  readTags?: ReadTags
  television?: boolean
}) {
  const [typed, type] = useState('')
  const text = typed.trim()
  const keys = page.groups
    .filter((group) => group.lookup)
    .map((group) => group.key)
  const { answer, searching } = useTypedSearch(
    text,
    keys.length === 0
      ? undefined
      : (asked) => findIn(keys, asked, filters, find),
  )
  const [kept, setKept] = useState({ answer, filters })
  if (kept.answer !== answer) setKept({ answer, filters })
  const tagGroup = page.groups.find(({ key }) => key === TAGS)
  const tags = useTagMenu(tagGroup, filters, readTags, television)
  const asked: Asked = {
    text,
    opened: kept.filters,
    found,
    answer: answer?.said === 'found' ? answer.found : undefined,
  }
  const browsing = text === '' && tagGroup !== undefined
  const listed =
    browsing && tags.parts
      ? partSections(tagGroup, tags.parts, filters, asked)
      : // The tags wait for the ones that have a title.
        browsing && tags.loading
        ? []
        : pageSections(
            text === '' ? page : searchable(page, tags.parts),
            filters,
            asked,
          )
  const sections = listed.map((section) => ({
    ...section,
    /** More of its values may be on their way: chips' shapes end it. */
    searching:
      (searching && !!section.group.lookup) || tags.coming === section.key,
    /** Its button brings the next ones. */
    more: section.rest
      ? {
          label: WORDS.more(section.rest),
          name: WORDS.moreOf(section.rest, section.title),
          press: () => void tags.more(section.key),
        }
      : undefined,
    /** The value the button just brought first: the focus goes to it. */
    fresh: tags.fresh?.part === section.key ? tags.fresh.value : undefined,
  }))
  const empty = text !== '' && sections.length === 0
  const waiting = searching || (browsing && tags.loading)
  return {
    typed,
    type,
    /** Why there is nothing to show; none with something. */
    notice:
      answer || searching
        ? searchNotice(answer, text, empty)
        : empty
          ? WORDS.noneFound(text)
          : browsing
            ? tagsNotice(tags, sections.length)
            : undefined,
    searching: waiting,
    /** What a search on its way draws where no section is: one of its own,
     * `headed` when the page heads its filters. */
    shape:
      waiting && !sections.some((section) => section.searching)
        ? { headed: page.groups.length > 1 || browsing }
        : undefined,
    sections,
  }
}
