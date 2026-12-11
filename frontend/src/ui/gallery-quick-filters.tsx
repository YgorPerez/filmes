import { useRef, type ReactNode } from 'react'
import {
  GALLERY_SORTS,
  galleryHref,
  galleryListState,
  withListState,
  type GallerySearch,
} from '#/content/gallery-search'
import type { GalleryView } from '#/platform/gallery'
import { cx } from './ds/cx'
import { Icon } from './ds/icons'
import { GALLERY } from './gallery.copy'
import { closeOnOutside } from './kit/dismiss'
import { listGroups } from './list-filter-groups'
import { ServiceLogo } from './service-logo'

// Explorar's five most used filters (#1478): Gênero, Década, Nota mínima,
// Onde assistir and Já vi, each a chip that opens a small menu under it.
// Every choice is a link to the Galeria with it (a list value turned on or
// off, a minimum, a mark), so the menus work before the JavaScript; with
// it (`go`), a tap stays on the page and closes the menu. A chip with its
// filter on is on the velvet's tint and says what is on. One menu opens at
// a time (the `<details>` share a `name`); a tap outside or Esc closes it.
// The rating mode (#1508) has the same chips, its links to its own page
// (`hrefOf`), without Onde assistir and Já vi (`marks`): it shows only
// the films not seen, and the services would ask TMDB of each one.

/** The address of a choice: the Galeria's, or the rating mode's. */
export type HrefOf = (next: GallerySearch) => string

/** The `name` the chips' menus share, so one opens at a time. */
const QUICK_MENUS = 'explorar-filtros'

/** The minimums the Nota menu offers. */
const RATINGS = [6, 7, 7.5, 8, 8.5]

type Choice = {
  readonly key: string
  readonly label: string
  readonly on: boolean
  readonly next: GallerySearch
  /** A service's logo before its name. */
  readonly logo?: { name: string; logo: string | null }
  /** What the chip says with this one on, when not its label. */
  readonly chip?: string
}

type ListGroup = 'genres' | 'decades' | 'services'

/** The query with the list value turned on, or off when it is on; an
 * excluded value turns into an included one. */
function toggled(
  search: GallerySearch,
  group: ListGroup,
  value: string,
): GallerySearch {
  const state = galleryListState(search)
  const { [value]: now, ...others } = state[group] ?? {}
  return withListState(search, {
    ...state,
    [group]: now === 'include' ? others : { ...others, [value]: 'include' },
  })
}

/** The query with a single value set, or dropped when it is `undefined`. */
function withValue<K extends 'nota' | 'visto'>(
  search: GallerySearch,
  key: K,
  value: GallerySearch[K],
): GallerySearch {
  const { [key]: _gone, ...rest } = search
  return value === undefined ? rest : { ...rest, [key]: value }
}

/** A list group's values as choices: each on when it is included. */
function listChoices(
  options: GalleryView['options'],
  search: GallerySearch,
  group: ListGroup,
): Choice[] {
  const state = galleryListState(search)
  const [listed] = listGroups(options, state, {}, [group])
  return (listed?.options ?? []).map((option) => ({
    key: option.value,
    label: option.label,
    on: state[group]?.[option.value] === 'include',
    next: toggled(search, group, option.value),
  }))
}

/** Onde assistir: the services of the row over the grid (her Casa's, or
 * the most common of Brazil), with their logos; the sheet's whole list
 * when there is no row. */
function serviceChoices(
  options: GalleryView['options'],
  search: GallerySearch,
): Choice[] {
  const all = listChoices(options, search, 'services')
  if (options.serviceRow.length === 0) return all
  const row = options.serviceRow.map((service) => {
    const choice = all.find((c) => c.key === String(service.id))
    return {
      key: String(service.id),
      label: service.name,
      on: choice?.on ?? false,
      next: toggled(search, 'services', String(service.id)),
      logo: { name: service.name, logo: service.logo },
    }
  })
  // A service on that the row does not show stays in the menu, to go.
  return [
    ...all.filter((c) => c.on && !row.some((r) => r.key === c.key)),
    ...row,
  ]
}

const ratingChoices = (search: GallerySearch): Choice[] => [
  {
    key: 'todas',
    label: GALLERY.any,
    on: search.nota === undefined,
    next: withValue(search, 'nota', undefined),
  },
  ...RATINGS.map((n) => ({
    key: String(n),
    label: GALLERY.ratingOf(n),
    chip: GALLERY.chips.nota(n),
    on: search.nota === n,
    next: withValue(search, 'nota', n),
  })),
]

const seenChoices = (search: GallerySearch): Choice[] =>
  (
    [
      [undefined, GALLERY.seenAny],
      ['sim', GALLERY.seenYes],
      ['nao', GALLERY.seenNo],
    ] as const
  ).map(([value, label]) => ({
    key: value ?? 'tanto-faz',
    label,
    on: search.visto === value,
    next: withValue(search, 'visto', value),
  }))

/** What a chip says: its name, or what is on (a single value's own
 * words, a list's value after the name, or how many). */
function chipWords(name: string, on: readonly Choice[], single: boolean) {
  const [first] = on
  if (first === undefined) return name
  if (single) return first.chip ?? first.label
  if (on.length === 1) return `${name}: ${first.label}`
  return `${name} · ${on.length}`
}

type QuickMenuProps = {
  name: string
  choices: readonly Choice[]
  /** One value at a time: the first choice is "any". */
  single: boolean
  go?: (next: GallerySearch) => void
  /** A line under the choices (the services' source). */
  foot?: ReactNode
  words?: string
  hrefOf?: HrefOf
}

/** One chip and its menu. A `single` menu's first choice ("Todos",
 * "Tanto faz") is the filter off, so it never counts as on. `words` in
 * place of the chip's own, as plain text (the order, "Ordenar: Mais
 * votados"), with the menu at the right on a wide screen. */
export function QuickMenu({
  name,
  choices,
  single,
  go,
  foot,
  words,
  hrefOf = galleryHref,
}: QuickMenuProps) {
  const details = useRef<HTMLDetailsElement | null>(null)
  const on = choices.filter((c, i) => c.on && !(single && i === 0))
  if (choices.length === 0) return null
  const text = words !== undefined
  return (
    <details
      ref={(element) => {
        details.current = element
        return closeOnOutside(element)
      }}
      name={QUICK_MENUS}
      className="group min-[560px]:relative"
    >
      <summary
        className={cx(
          'inline-flex min-h-11 cursor-pointer list-none items-center gap-1 rounded-sm text-control-s select-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink [&::-webkit-details-marker]:hidden',
          text
            ? 'px-1 text-fg hover:text-brand-ink'
            : 'border-(length:--border-width-stroke) px-3',
          !text &&
            (on.length > 0
              ? 'border-brand-ink bg-brand-tint text-brand-ink'
              : 'border-line-strong bg-raised text-fg hover:border-fg'),
        )}
      >
        <span className="max-w-[24ch] truncate">
          {words ?? chipWords(name, on, single)}
        </span>
        <Icon
          name="chevronDown"
          size={16}
          className="transition-transform duration-(--duration-state) group-open:rotate-180"
        />
      </summary>
      <div
        className={cx(
          'absolute inset-x-0 z-20 mt-2 max-h-[min(60dvh,24rem)] overflow-y-auto overscroll-contain rounded-md border border-line bg-raised p-1 min-[560px]:inset-x-auto min-[560px]:w-72',
          text ? 'min-[560px]:right-0' : 'min-[560px]:left-0',
        )}
      >
        <ul aria-label={name} className="flex flex-col">
          {choices.map((choice) => (
            <li key={choice.key}>
              <a
                href={hrefOf(choice.next)}
                aria-current={choice.on ? 'true' : undefined}
                onClick={
                  go &&
                  ((event) => {
                    if (event.metaKey || event.ctrlKey || event.shiftKey) return
                    event.preventDefault()
                    if (details.current) details.current.open = false
                    go(choice.next)
                  })
                }
                className={cx(
                  'flex min-h-11 items-center gap-2 rounded-sm px-3 text-control-s no-underline hover:bg-sunken focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-ink',
                  choice.on ? 'font-bold text-brand-ink' : 'text-fg',
                )}
              >
                {choice.logo && (
                  <ServiceLogo
                    name={choice.logo.name}
                    logo={choice.logo.logo}
                    className="size-6"
                  />
                )}
                <span className="flex-1">{choice.label}</span>
                {choice.on && <Icon name="check" size={16} />}
              </a>
            </li>
          ))}
        </ul>
        {foot && (
          <p className="px-3 pt-1 pb-2 text-caption text-fg-2">{foot}</p>
        )}
      </div>
    </details>
  )
}

export function GalleryQuickFilters({
  options,
  search,
  go,
  hrefOf,
  marks = true,
}: {
  options: GalleryView['options']
  search: GallerySearch
  /** Goes to the Galeria of `next` without loading the page again. */
  go?: (next: GallerySearch) => void
  hrefOf?: HrefOf
  /** Onde assistir and Já vi; off in the rating mode. */
  marks?: boolean
}) {
  return (
    <>
      <QuickMenu
        name={GALLERY.genre}
        choices={listChoices(options, search, 'genres')}
        single={false}
        go={go}
        hrefOf={hrefOf}
      />
      <QuickMenu
        name={GALLERY.decade}
        choices={listChoices(options, search, 'decades')}
        single={false}
        go={go}
        hrefOf={hrefOf}
      />
      <QuickMenu
        name={GALLERY.quickRating}
        choices={ratingChoices(search)}
        single
        go={go}
        hrefOf={hrefOf}
      />
      {marks && (
        <QuickMenu
          name={GALLERY.services}
          choices={serviceChoices(options, search)}
          single={false}
          go={go}
          foot={GALLERY.justWatch}
          hrefOf={hrefOf}
        />
      )}
      {marks && (
        <QuickMenu
          name={GALLERY.seenYes}
          choices={seenChoices(search)}
          single
          go={go}
          hrefOf={hrefOf}
        />
      )}
    </>
  )
}

/** "Ordenar: Mais votados" beside the count (#1478): a menu of links. */
export function GallerySortMenu({
  search,
  go,
  hrefOf,
}: {
  search: GallerySearch
  go?: (next: GallerySearch) => void
  hrefOf?: HrefOf
}) {
  const now = search.ordem ?? 'votos'
  const { ordem: _o, ...rest } = search
  return (
    <QuickMenu
      name={GALLERY.sort}
      single
      words={GALLERY.sortBy(GALLERY.sorts[now])}
      go={go}
      hrefOf={hrefOf}
      choices={GALLERY_SORTS.map((sort) => ({
        key: sort,
        label: GALLERY.sorts[sort],
        on: sort === now,
        next: sort === 'votos' ? rest : { ...rest, ordem: sort },
      }))}
    />
  )
}
