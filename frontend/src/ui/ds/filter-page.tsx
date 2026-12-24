import { useLayoutEffect, useRef, type ReactNode } from 'react'
import type { Filters, Group, Option } from '@filmes/finder/discovery'
import {
  FILTER_LAYOUT_WORDS,
  type FilterPage,
} from '@filmes/finder/filter-layout'
import { useFilterPage, type FindOptions } from '@filmes/finder/filter-page'
import type { ReadTags } from '@filmes/finder/tag-menu'
import { Button } from './button'
import { TriChip } from './chip'
import { SearchingChips, SearchingHeading } from './searching'
import { TextField } from './field'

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
  /** Reads every tag in its group (#3371). */
  readTags?: ReadTags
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
      {sections.map(({ key, group, values, more, ...section }) => (
        <Section
          key={key}
          title={section.title}
          under={section.under}
          named={section.named}
          hint={section.hint ?? props.hints[group.key]}
          fresh={section.fresh}
        >
          {values.map(({ value, label, state }) => (
            <span key={value} data-value={value} className="contents">
              <TriChip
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
            </span>
          ))}
          {/* The button that asked stays, with the focus, until they come. */}
          {more && (
            <Button variant="quiet" aria-label={more.name} onClick={more.press}>
              {more.label}
            </Button>
          )}
          {section.searching && <SearchingChips />}
        </Section>
      ))}
      {shape && (
        <div>
          {shape.headed && <SearchingHeading />}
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
  under,
  named,
  hint,
  fresh,
  children,
}: {
  title: string
  /** The filter a letter's part is of: the reader hears both. */
  under?: string
  /** Its name is on the screen already: the page's title, or its only
   * chip. */
  named: boolean
  hint?: string
  /** The value its button just brought first: the focus goes on from it. */
  fresh?: string
  children: ReactNode
}) {
  const chips = useRef<HTMLDivElement>(null)
  // In the commit that takes the button away: a moment later, the dialog has
  // already taken the focus back for itself.
  useLayoutEffect(() => {
    if (fresh === undefined) return
    chips.current
      ?.querySelector<HTMLElement>(`[data-value="${CSS.escape(fresh)}"] button`)
      ?.focus({ preventScroll: true })
  }, [fresh])
  return (
    <fieldset className="m-0 min-w-0 border-0 p-0">
      <legend
        className={
          named
            ? 'sr-only'
            : under
              ? 'mb-2 p-0 text-control-s text-fg-2'
              : 'mb-2 p-0 text-title-s text-fg'
        }
      >
        {under && <span className="sr-only">{under}, </span>}
        {title}
      </legend>
      {hint && <p className="mb-3 text-caption text-fg-2">{hint}</p>}
      <div ref={chips} className="flex flex-wrap gap-2">
        {children}
      </div>
    </fieldset>
  )
}
