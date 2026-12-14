import { AppLink } from '#/ui/app-link'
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
import { TriToggle } from './tri-toggle'

// Explorar's five most used filters (#1478): Gênero, Década, Nota mínima,
// Onde assistir, each a chip that opens a small menu under it, and Já vi,
// the toggle triplo right in the row (#1543: Tanto faz · Já vi · Não vi,
// one tap, no menu).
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

export type Choice<S = GallerySearch> = {
  readonly key: string
  readonly label: string
  readonly on: boolean
  readonly next: S
  /** A service's logo before its name. */
  readonly logo?: { name: string; logo: string | null }
  /** What the chip says with this one on, when not its label. */
  readonly chip?: string
  /** "Tanto faz": the group off, never counted as on (#1556). */
  readonly any?: boolean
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

/** A list group's choices after "Tanto faz", the first, as Já vi has it
 * (#1556): on while the group has nothing on, and its link takes the
 * group's values out, excluded ones too. */
function withAny(
  search: GallerySearch,
  group: ListGroup,
  choices: readonly Choice[],
): Choice[] {
  if (choices.length === 0) return []
  const { [group]: values, ...others } = galleryListState(search)
  return [
    {
      key: 'tanto-faz',
      label: GALLERY.listAny,
      on: values === undefined || Object.keys(values).length === 0,
      next: withListState(search, others),
      any: true,
    },
    ...choices,
  ]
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
function chipWords<S>(name: string, on: readonly Choice<S>[], single: boolean) {
  const [first] = on
  if (first === undefined) return name
  if (single) return first.chip ?? first.label
  if (on.length === 1) return `${name}: ${first.label}`
  return `${name} · ${on.length}`
}

type QuickMenuProps<S> = {
  name: string
  choices: readonly Choice<S>[]
  /** One value at a time: the first choice is "any". */
  single: boolean
  go?: (next: S) => void
  /** A line under the choices (the services' source). */
  foot?: ReactNode
  words?: string
  shortWords?: string
  hrefOf?: (next: S) => string
  /** From 560px, the menu opens to the chip's left: the chip ends the
   * line (Ordenar, #1594). */
  end?: boolean
  /** A narrower chip that gives way to its row, its words cut short
   * rather than wrapping the row (the Grade de sementes's, #1646). */
  dense?: boolean
}

/** One chip and its menu. A `single` menu's first choice ("Todos",
 * "Tanto faz") is the filter off, so it never counts as on. `words` in
 * place of the chip's own (the order, "Ordenar: Mais votados"). */
export function QuickMenu<S = GallerySearch>({
  name,
  choices,
  single,
  go,
  foot,
  words,
  shortWords,
  hrefOf = galleryHref as (next: S) => string,
  end = false,
  dense = false,
}: QuickMenuProps<S>) {
  const details = useRef<HTMLDetailsElement | null>(null)
  const on = choices.filter((c, i) => c.on && !c.any && !(single && i === 0))
  if (choices.length === 0) return null
  return (
    <details
      ref={(element) => {
        details.current = element
        return closeOnOutside(element)
      }}
      name={QUICK_MENUS}
      className={cx('group min-[560px]:relative', dense && 'min-w-0')}
    >
      <summary
        aria-label={shortWords ? words : undefined}
        className={cx(
          'inline-flex min-h-11 max-w-full cursor-pointer list-none items-center gap-1 rounded-sm border-(length:--border-width-stroke) text-control-s select-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink [&::-webkit-details-marker]:hidden',
          dense ? 'px-2' : 'px-3',
          on.length > 0
            ? 'border-brand-ink bg-brand-tint text-brand-ink'
            : 'border-line-strong bg-raised text-fg hover:border-fg',
        )}
      >
        <span className="max-w-[24ch] truncate">
          {shortWords ?? words ?? chipWords(name, on, single)}
        </span>
        <Icon
          name="chevronDown"
          size={16}
          className="shrink-0 transition-transform duration-(--duration-state) group-open:rotate-180"
        />
      </summary>
      <div
        className={cx(
          'absolute inset-x-0 z-20 mt-2 max-h-[min(60dvh,24rem)] overflow-y-auto overscroll-contain rounded-md border border-line bg-raised p-1 min-[560px]:inset-x-auto min-[560px]:w-72',
          end ? 'min-[560px]:right-0' : 'min-[560px]:left-0',
        )}
      >
        <ul aria-label={name} className="flex flex-col">
          {choices.map((choice) => (
            <li key={choice.key}>
              <AppLink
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
              </AppLink>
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
        choices={withAny(
          search,
          'genres',
          listChoices(options, search, 'genres'),
        )}
        single={false}
        go={go}
        hrefOf={hrefOf}
      />
      <QuickMenu
        name={GALLERY.decade}
        choices={withAny(
          search,
          'decades',
          listChoices(options, search, 'decades'),
        )}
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
      {marks && <SeenToggle search={search} go={go} hrefOf={hrefOf} />}
    </>
  )
}

/** Já vi as the toggle triplo (#1543). */
function SeenToggle({
  search,
  go,
  hrefOf = galleryHref,
}: {
  search: GallerySearch
  go?: (next: GallerySearch) => void
  hrefOf?: HrefOf
}) {
  const choices = seenChoices(search)
  return (
    <TriToggle
      label={GALLERY.seenYes}
      options={choices.map((choice) => ({
        key: choice.key,
        label: choice.label,
        href: hrefOf(choice.next),
        current: choice.on,
      }))}
      go={
        go &&
        ((key) => {
          const choice = choices.find((c) => c.key === key)
          if (choice) go(choice.next)
        })
      }
    />
  )
}

/** "Ordenar: Mais votados", a button in the filter row (#1543): a menu of
 * links, on the velvet's tint when the order is not the first. */
export function GallerySortMenu({
  search,
  go,
  hrefOf,
  end,
}: {
  search: GallerySearch
  go?: (next: GallerySearch) => void
  hrefOf?: HrefOf
  /** It ends its line: the menu opens to its left. */
  end?: boolean
}) {
  const now = search.ordem ?? 'votos'
  const { ordem: _o, ...rest } = search
  return (
    <QuickMenu
      name={GALLERY.sort}
      single
      words={GALLERY.sortBy(GALLERY.sorts[now])}
      shortWords={end ? GALLERY.sorts[now] : undefined}
      dense={end}
      go={go}
      hrefOf={hrefOf}
      end={end}
      choices={GALLERY_SORTS.map((sort) => ({
        key: sort,
        label: GALLERY.sorts[sort],
        on: sort === now,
        next: sort === 'votos' ? rest : { ...rest, ordem: sort },
      }))}
    />
  )
}
