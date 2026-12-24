import type { ReactNode } from 'react'
import type { Filters, Group, Option } from '@filmes/finder/discovery'
import {
  FILTER_LAYOUT_WORDS,
  type FilterPage,
} from '@filmes/finder/filter-layout'
import { useFilterPage, type FindOptions } from '@filmes/finder/filter-page'
import { SearchingChips, TriChip } from './chip'
import { TextField } from './field'
import { SkeletonText } from './skeleton'

// A page of Filtros (#3176): every value of a filter as chips, or of the filters a row holds, each under its heading.
// What it has, and its one search, is `@filmes/finder/filter-page`; this draws it.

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
  const { page } = props
  const { typed, type, notice, searching, shape, sections } =
    useFilterPage(props)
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
          onChange={(event) => type(event.target.value)}
        />
      )}
      {sections.map(({ group, named, values, searching: more }) => (
        <Section
          key={group.key}
          title={group.title}
          named={named}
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
          {more && <SearchingChips />}
        </Section>
      ))}
      {shape && (
        <div>
          {shape.headed && (
            <SkeletonText width="8rem" className="mb-2 text-title-s" />
          )}
          <div className="flex flex-wrap gap-2">
            <SearchingChips />
          </div>
        </div>
      )}
      <p role="status" className={notice ? 'text-body-m text-fg-2' : 'sr-only'}>
        {notice ?? (searching && FILTER_LAYOUT_WORDS.searching)}
      </p>
    </div>
  )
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
