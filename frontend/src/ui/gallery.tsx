import {
  GALLERY_OFFERS,
  GALLERY_YEARS,
  galleryListState,
  gallerySearch,
  offerField,
  offersOf,
  type GalleryOffer,
  type GallerySearch,
  GALLERY_SORTS,
  galleryHref,
  withListState,
  GALLERY_AGE_RATINGS,
  GALLERY_PATH,
  filtersOn,
  OTHER_FILTERS,
  type OtherFilter,
  rateModeHref,
  searchOnly,
  GALLERY_PARAMS,
  LIST_GROUPS,
  triName,
  type ListState,
  newSessionLike,
  type NominationSession,
  type SeenSaid,
} from '#/content/gallery-search'
import { Segmented, SegmentedLinks } from './ds/segmented'
import { TriChip } from './ds/chip'
import {
  GALLERY,
  useNominations,
  type Nominations,
  type SendNominate,
  useSeenMarks,
  type SeenMarks,
  type SendSeen,
  useWatchlistMarks,
  type SendWatchlist,
  type WatchlistMarks,
  listGroups,
  LIST_FILTERS,
  GALLERY_RATING,
} from './gallery-query'
import { AppLink, Button, IconButton } from './ds/button'
import {
  createContext,
  useContext,
  lazy,
  Suspense,
  type MouseEvent,
  useRef,
  type ReactNode,
  useCallback,
  useEffect,
  useState,
  useId,
} from 'react'
import type { GalleryView, GalleryFilm } from '#/platform/people'
import { cx } from './ds/cx'
import { Icon } from './ds/icons'
import { closeOnOutside } from './ds/sheet-behaviour'
import {
  SeenAndRating,
  ListFilterControls,
  useLearned,
  type OtherFilterChip,
  TriToggle,
} from './list-filters'
import { ServiceLogo, ExploreTabs } from './explore-tabs'
import { controlValues, shelvesOf, buttonVariants } from './session-actions'
import { readGalleryCount } from '#/content/gallery'
import {
  buttonClass,
  MENU_LABEL,
  MENU_ROW,
  MENU_PANEL,
} from './ds/button-class'
import { Select, TextField } from './ds/field'
import { FilterFields } from './ds/filter-fields'
import { fadeOf, useHiddenEdges } from './ds/hidden-edges'
import { useHydrated } from './post-form'
import { weekdayDate } from './dates'
import { Poster, PredictedFact, PosterCardSkeleton } from './ds/poster'
import { takeSheet } from './came-from'
import { Carousel, CarouselContent, CarouselItem } from './shadcn/carousel'
import { CATALOG_SEARCH } from './film-search'
import { EmptyState } from './ds/notice'
import { LoadMore, VirtualGrid, type GridColumns } from './ds/virtual-grid'
import { SkeletonText } from './ds/skeleton'
import type { MorePages } from './feed'
import { SheetHeader } from './ds/sheet'
import { RatingEnds } from './rating-scale'

// The 1–10 strip of the Galeria's rating mode (#569): the Nota of the film
// the Dono tapped, and "Não vi". Seen is said with a Nota (#1542): "Vi,
// sem nota" and "Já vi, mas reveria" are only the swipe's. While it is open the
// digits rate (1 to 9, and 0 for 10) and Esc closes it, unless the focus
// is in a field. It is a dialog (#1558), named by its heading, "Nota de"
// and the film (#1600), and closing it gives the focus back to the poster. A piece of its own, so the per-Session "Quem já viu?"
// grid (#543) can take it.

/** A digit key's Nota: 1 to 9, and 0 for 10. */
const digitRating = (key: string) =>
  /^[0-9]$/.test(key) ? (key === '0' ? 10 : Number(key)) : null

const inField = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  target.closest('input, select, textarea') !== null

/** The digits and Esc while the strip is open. */
function useKeys(onRate: (n: number) => void, onClose: () => void) {
  useEffect(() => {
    const listen = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return
      if (inField(event.target)) return
      if (event.key === 'Escape') return onClose()
      const rating = digitRating(event.key)
      if (rating === null) return
      event.preventDefault()
      onRate(rating)
    }
    document.addEventListener('keydown', listen)
    return () => document.removeEventListener('keydown', listen)
  }, [onRate, onClose])
}

/** The film's title, the dialog's heading and name (#1600), in the
 * sheets' own header (#1650): the handle, then the ✕ at the start. Pulled
 * out to the foot bar's edges, where a sheet's header sits. */
function Head({
  id,
  title,
  onClose,
}: {
  id: string
  title: string
  onClose: () => void
}) {
  return (
    <div className="-mx-3 -mt-2">
      <SheetHeader
        heading={id}
        closeLabel={GALLERY_RATING.close}
        onClose={onClose}
        title={
          <>
            <span className="sr-only">{GALLERY_RATING.stripLead} </span>
            {title}
          </>
        }
      />
    </div>
  )
}

/** The ten Notas, the one in the draft pressed. */
function Digits({
  value,
  onRate,
}: {
  value?: number | 'seen'
  onRate: (rating: number) => void
}) {
  return (
    <div className="grid grid-cols-5 gap-xs min-[560px]:grid-cols-10">
      {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
        <button
          key={n}
          type="button"
          aria-label={GALLERY_RATING.ratingOf(n)}
          aria-pressed={value === n}
          onClick={() => onRate(n)}
          className={buttonVariants({
            variant: 'option',
            className: 'px-0 tabular-nums',
          })}
        >
          {n}
        </button>
      ))}
    </div>
  )
}

/** The parent gives each film a strip of its own (`key`): it takes the
 * focus as it opens, without scrolling: on a bar stuck to the foot of the
 * screen, the browser scrolled to where the bar would be without sticking,
 * and the page jumped down (#968). A dialog (#1558): as it closes, the
 * focus goes back to what opened it (the poster, or its Já vi), when that
 * is still on the page and the focus was in the strip, or nowhere. */
function useFocusOnOpen() {
  const group = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const opener =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null
    const strip = group.current
    strip?.focus({ preventScroll: true })
    return () => {
      const now = document.activeElement
      const lost = now === null || now === document.body || strip?.contains(now)
      if (lost && opener?.isConnected) opener.focus({ preventScroll: true })
    }
  }, [])
  return group
}

/** A button of the row under the digits. */
function Option({
  label,
  pressed,
  onClick,
}: {
  label: string
  pressed?: boolean
  onClick: () => void
}) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onClick}
      className={buttonVariants({ variant: 'option' })}
    >
      {label}
    </button>
  )
}

export function RatingStrip({
  title,
  value,
  onRate,
  onSkip,
  onDetails,
  onClose,
}: {
  /** The film's title, as its poster says it. */
  title: string
  /** What the draft holds for the film already. */
  value?: number | 'seen'
  onRate: (rating: number) => void
  /** "Não vi", in the rating mode. */
  onSkip?: () => void
  /** Opens this film's full sheet from Dar notas. */
  onDetails?: () => void
  onClose: () => void
}) {
  const group = useFocusOnOpen()
  const heading = useId()
  useKeys(onRate, onClose)
  return (
    // Open in place, not modal: the strip sits on the poster or the bar
    // (#1558), so the browser's dialog box styles are undone.
    <dialog
      open
      ref={group}
      tabIndex={-1}
      aria-labelledby={heading}
      className="static m-0 flex w-full max-w-none flex-col gap-sm border-0 bg-transparent p-0 text-inherit outline-none"
    >
      <Head id={heading} title={title} onClose={onClose} />
      <div className="flex flex-col gap-1">
        <Digits value={value} onRate={onRate} />
        <RatingEnds />
      </div>
      {onSkip && (
        <div className="flex flex-wrap gap-xs">
          <Option label={GALLERY_RATING.notSeen} onClick={onSkip} />
        </div>
      )}
      {onDetails && (
        <button
          type="button"
          className={buttonVariants({ variant: 'option' })}
          onClick={onDetails}
        >
          Ver detalhes
        </button>
      )}
    </dialog>
  )
}

// The filter sheet's year shortcuts and offer types (#1177, map #1173). "Este ano" and "Ano passado" are one choice
// of three, the year counted by the engine's Today. With a service on, "O que conta no serviço" says which offers
// count: assinatura and grátis ou com anúncios as before (#559), aluguel and compra when she asks. Over the sheet's
// draft (`set`), or as a plain form's fields: the form always shows the offers, since a box there turns no service
// on, and the address drops an `oferta` with no service. "Lançamento" shows above the years (#1235): alone, "Este
// ano" read as "watched this year".

const YEAR_OPTIONS = [
  { value: '', label: GALLERY.yearAny },
  ...GALLERY_YEARS.map((year) => ({
    value: year,
    label: GALLERY.years[year],
  })),
]

/** Whether the query has a service on, included or excluded. */
const serviceOn = (search: GallerySearch) =>
  Object.keys(galleryListState(search).services ?? {}).length > 0

/** The offers with `offer` turned on or off. */
const toggled = (on: ReadonlyArray<GalleryOffer>, offer: GalleryOffer) =>
  on.includes(offer) ? on.filter((o) => o !== offer) : [...on, offer]

/** One offer: a chip over the draft (`onToggle`), or a plain form's box. */
function OfferToggle({
  offer,
  on,
  onToggle,
}: {
  offer: GalleryOffer
  on: boolean
  onToggle?: () => void
}) {
  if (onToggle)
    return (
      <TriChip
        label={GALLERY.offerNames[offer]}
        state={on ? 'include' : 'none'}
        onCycle={onToggle}
      />
    )
  return (
    <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 text-control-s">
      <input
        type="checkbox"
        name="oferta"
        value={offer}
        defaultChecked={on}
        className="size-5 accent-brand"
      />
      {GALLERY.offerNames[offer]}
    </label>
  )
}

function Offers({
  search,
  set,
}: {
  search: GallerySearch
  set?: (next: GallerySearch) => void
}) {
  const on = offersOf(search)
  return (
    <fieldset className="m-0 min-w-0 border-0 p-0 font-ui text-fg">
      <legend className="mb-1.5 p-0 text-control-s">{GALLERY.offers}</legend>
      <div className="flex flex-wrap gap-x-4 gap-y-2">
        {GALLERY_OFFERS.map((offer) => (
          <OfferToggle
            key={offer}
            offer={offer}
            on={on.includes(offer)}
            onToggle={
              set &&
              (() =>
                set(
                  gallerySearch({
                    ...search,
                    oferta: offerField(toggled(on, offer)),
                  }),
                ))
            }
          />
        ))}
      </div>
      <p className="mt-1.5 text-caption text-fg-2">{GALLERY.offersHint}</p>
    </fieldset>
  )
}

function GalleryOfferFilters({
  search,
  set,
  services = true,
}: {
  search: GallerySearch
  /** Writes the sheet's draft; none, the fields of a plain form. */
  set?: (next: GallerySearch) => void
  /** The page has the streaming services: the rating mode has none. */
  services?: boolean
}) {
  return (
    <>
      <Segmented
        label={GALLERY.year}
        showLabel
        name={set ? undefined : 'ano'}
        options={YEAR_OPTIONS}
        value={search.ano ?? ''}
        onChange={(value) =>
          set?.(gallerySearch({ ...search, ano: value || undefined }))
        }
      />
      {/* Why it is beside the Década, and not one of its chips (#1556). */}
      <p className="-mt-2 text-caption text-fg-2">{GALLERY.yearHint}</p>
      {services && (set === undefined || serviceOn(search)) && (
        <Offers search={search} set={set} />
      )}
    </>
  )
}

// Explorar's five most used filters (#1478): Gênero, Década, Nota mínima, Onde assistir, each a chip that opens a
// small menu under it, and Já vi, the toggle triplo right in the row (#1543: Tanto faz · Já vi · Não vi, one tap, no
// menu). Every choice is a link to the Galeria with it (a list value turned on or off, a minimum, a mark), so the
// menus work before the JavaScript; with it (`go`), a tap stays on the page and closes the menu. A chip with its
// filter on is on the velvet's tint and says what is on. One menu opens at a time (the `<details>` share a `name`); a
// tap outside or Esc closes it. The rating mode (#1508) has the same chips, its links to its own page (`hrefOf`),
// without Onde assistir and Já vi (`marks`): it shows only the films not seen, and the services would ask TMDB of
// each one.

/** The address of a choice: the Galeria's, or the rating mode's. */
type HrefOf = (next: GallerySearch) => string

/** The `name` the chips' menus share, so one opens at a time. */
const QUICK_MENUS = 'explorar-filtros'

/** The minimums the Nota menu offers. */
const GALLERY_QUICK_FILTERS_RATINGS = [6, 7, 7.5, 8, 8.5]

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
function galleryQuickFiltersToggled(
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
    next: galleryQuickFiltersToggled(search, group, option.value),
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
      next: galleryQuickFiltersToggled(search, 'services', String(service.id)),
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
  ...GALLERY_QUICK_FILTERS_RATINGS.map((n) => ({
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
      <QuickSummary
        dense={dense}
        active={on.length > 0}
        label={shortWords ? words : undefined}
        text={shortWords ?? words ?? chipWords(name, on, single)}
      />
      <div
        className={cx(
          'absolute inset-x-0 z-20 mt-2 max-h-[min(60dvh,24rem)] overflow-y-auto overscroll-contain rounded-md border border-line bg-raised p-1 min-[560px]:inset-x-auto min-[560px]:w-72',
          end ? 'min-[560px]:right-0' : 'min-[560px]:left-0',
        )}
      >
        <QuickChoices
          name={name}
          choices={choices}
          go={go}
          hrefOf={hrefOf}
          close={() => {
            if (details.current) details.current.open = false
          }}
        />
        {foot && (
          <p className="px-3 pt-1 pb-2 text-caption text-fg-2">{foot}</p>
        )}
      </div>
    </details>
  )
}

function QuickSummary({
  dense,
  active,
  label,
  text,
}: {
  dense: boolean
  active: boolean
  label?: string
  text: string
}) {
  return (
    <summary
      aria-label={label}
      className={cx(
        'inline-flex min-h-11 max-w-full cursor-pointer list-none items-center gap-1 rounded-sm border-(length:--border-width-stroke) text-control-s select-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink [&::-webkit-details-marker]:hidden',
        dense ? 'px-2' : 'px-3',
        active
          ? 'border-brand-ink bg-brand-tint text-brand-ink'
          : 'border-line-strong bg-raised text-fg hover:border-fg',
      )}
    >
      <span className="max-w-[24ch] truncate">{text}</span>
      <Icon
        name="chevronDown"
        size={16}
        className="shrink-0 transition-transform duration-(--duration-state) group-open:rotate-180"
      />
    </summary>
  )
}

function QuickChoices<S>({
  name,
  choices,
  go,
  hrefOf,
  close,
}: Pick<QuickMenuProps<S>, 'name' | 'choices' | 'go'> & {
  hrefOf: (next: S) => string
  close: () => void
}) {
  return (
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
                close()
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
  )
}

function GalleryQuickFilters({
  sort,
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
  sort?: boolean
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
      {sort && <GallerySortMenu search={search} go={go} hrefOf={hrefOf} />}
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
function GallerySortMenu({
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

// The Galeria's filters (#989, map #985): the band over the grid, with "Filtros" and what is on, and the design
// system's sheet, where every list filter takes several values, each included or excluded, the count of what they
// leave on its button. The sheet holds the Galeria's other filters too (the order, the IMDb minimums, Já vi?, Na
// minha lista, Os 250 de maior nota). Applying goes to the Galeria of the new query (`onSearch`), back on the first
// page. Before the script runs, or with none, "Filtros" is a native disclosure with a GET form to `path`: each value
// a three-way radio (#1294), read over the address's two fields.

const RATINGS = [6, 7, 7.5, 8, 8.5]
const VOTES = [1000, 10000, 100000, 500000]

/** A fixed list's values, with the address's own when it is not one of
 * them (a link may say `nota=6.5`). */
const withCurrent = (values: readonly number[], current?: number) =>
  current === undefined || values.includes(current)
    ? values
    : [...values, current].sort((a, b) => a - b)

const choices = (
  values: readonly number[],
  label: (n: number) => string,
  current?: number,
) => [
  { value: '', label: GALLERY.any },
  ...withCurrent(values, current).map((n) => ({
    value: String(n),
    label: label(n),
  })),
]

type Marks = {
  /** "Já vi?", "Na minha lista" and the streaming services: the rating
   * mode has none of them. */
  readonly marks: boolean
  /** Explorar's quick chips hold the order, the Nota mínima and Já vi
   * (#1478): the sheet leaves them out. */
  readonly quick?: boolean
  /** The shelves are on the page, "Os 250 de maior nota" with them: on,
   * the form carries it along. */
  readonly shelves: boolean
  readonly topRated: number
}

const SORT_OPTIONS = GALLERY_SORTS.map((sort) => ({
  value: sort === 'votos' ? '' : sort,
  label: GALLERY.sorts[sort],
}))

const AGE_RATING_OPTIONS = [
  { value: '', label: GALLERY.any },
  ...GALLERY_AGE_RATINGS.map((rating) => ({
    value: String(rating),
    label: GALLERY.ageRatingOf(rating),
  })),
]

const SEEN_OPTIONS = [
  { value: '', label: GALLERY.seenAny },
  { value: 'sim', label: GALLERY.seenYes },
  { value: 'nao', label: GALLERY.seenNo },
]

/** A select over the draft (`change`), or a plain form's field. */
const selectProps = (
  search: GallerySearch,
  name: 'ordem' | 'nota' | 'votos' | 'classificacao',
  change: ((patch: Record<string, unknown>) => void) | undefined,
) =>
  change
    ? {
        value: search[name] === undefined ? '' : String(search[name]),
        onChange: (event: { target: { value: string } }) =>
          change({ [name]: event.target.value }),
      }
    : {
        name,
        defaultValue: search[name] === undefined ? '' : String(search[name]),
      }

/** "Na minha lista" or "Os 250 de maior nota": a chip over the draft
 * (`change`), or a plain form's box. */
function ExtraToggle({
  search,
  name,
  label,
  change,
}: {
  search: GallerySearch
  name: 'lista' | 'maior_nota'
  label: string
  change: ((patch: Record<string, unknown>) => void) | undefined
}) {
  if (change)
    return (
      <TriChip
        label={label}
        state={search[name] === 'sim' ? 'include' : 'none'}
        onCycle={() =>
          change({ [name]: search[name] === 'sim' ? undefined : 'sim' })
        }
      />
    )
  return (
    <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 text-control-s">
      <input
        type="checkbox"
        name={name}
        value="sim"
        defaultChecked={search[name] === 'sim'}
        className="size-5 accent-brand"
      />
      {label}
    </label>
  )
}

/** The sheet's controls that are not a list: as a plain form's fields
 * (`set` absent) or over the draft. */
function Extras({
  search,
  set,
  marks,
}: {
  search: GallerySearch
  set?: (next: GallerySearch) => void
  marks: Marks
}) {
  const change = (patch: Record<string, unknown>) =>
    set?.(gallerySearch({ ...search, ...patch }))

  const toggle = (name: 'lista' | 'maior_nota', label: string) => (
    <ExtraToggle
      search={search}
      name={name}
      label={label}
      change={set && change}
    />
  )
  const quick = marks.quick === true && set !== undefined

  return (
    <>
      <SortAndRatings quick={quick} search={search} change={set && change} />
      <SeenAndRating
        seen={
          marks.marks && !quick
            ? {
                label: GALLERY.seen,
                name: set ? undefined : 'visto',
                options: SEEN_OPTIONS,
                value: search.visto ?? '',
                onChange: (value) => change({ visto: value }),
              }
            : undefined
        }
        rating={
          <Select
            label={GALLERY.ageRating}
            hint={
              // Only a ceiling leaves films out (#1368): "Todos" has no
              // line to say.
              search.classificacao === undefined
                ? undefined
                : GALLERY.ageRatingHint
            }
            options={AGE_RATING_OPTIONS}
            {...selectProps(search, 'classificacao', set && change)}
          />
        }
      />
      <div className="flex flex-wrap gap-2">
        {marks.marks && toggle('lista', GALLERY.watchlist)}
        {(!marks.shelves || set) &&
          toggle('maior_nota', GALLERY.topRated(marks.topRated))}
      </div>
    </>
  )
}

function SortAndRatings({
  quick,
  search,
  change,
}: {
  quick: boolean
  search: GallerySearch
  change?: (patch: Record<string, unknown>) => void
}) {
  const select = (name: 'ordem' | 'nota' | 'votos' | 'classificacao') =>
    selectProps(search, name, change)
  const votes = (
    <Select
      label={GALLERY.votes}
      options={choices(VOTES, GALLERY.votesOf, search.votos)}
      {...select('votos')}
    />
  )
  return (
    <>
      {' '}
      {!quick && (
        <Select
          label={GALLERY.sort}
          options={SORT_OPTIONS}
          {...select('ordem')}
        />
      )}
      {quick ? (
        votes
      ) : (
        <div className="grid grid-cols-2 gap-3">
          <Select
            label={GALLERY.rating}
            options={choices(RATINGS, GALLERY.ratingOf, search.nota)}
            {...select('nota')}
          />
          {votes}
        </div>
      )}
    </>
  )
}

type PlainFiltersProps = {
  groups: ReturnType<typeof listGroups>
  search: GallerySearch
  path: string
  keep: Readonly<Record<string, string>>
  marks: Marks
  cleared: string
  /** The disclosure's words: Explorar's "Mais filtros" (#1478). */
  summary?: string
}

/** The filters before the script: a disclosure with the GET form. */
function PlainFilters({
  groups,
  search,
  path,
  keep,
  marks,
  cleared,
  summary,
}: PlainFiltersProps) {
  const on = filtersOn(search)
  return (
    <details className="font-ui text-fg">
      <summary
        className={buttonClass({
          variant: 'secondary',
          className: 'list-none rounded-t-seat-top rounded-b-seat-bottom',
        })}
      >
        <Icon name="filter" size={18} />
        {summary ?? LIST_FILTERS.summary(on)}
      </summary>
      <form
        role="search"
        aria-label={GALLERY.filters}
        ref={controlValues({
          ...keep,
          lista_id: search.lista_id,
          maior_nota: marks.shelves ? search.maior_nota : undefined,
        })}
        method="get"
        action={path}
        className="mt-3 flex flex-col gap-4 rounded-md border border-line bg-raised p-4"
      >
        <Extras search={search} marks={marks} />
        <GalleryOfferFilters search={search} services={marks.marks} />
        <FilterFields
          groups={groups}
          filters={galleryListState(search)}
          nameOf={(group) =>
            triName(GALLERY_PARAMS, group as keyof typeof GALLERY_PARAMS)
          }
        />
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit">{GALLERY.apply}</Button>
          {on > 0 && (
            <AppLink
              href={cleared}
              className={buttonClass({ variant: 'quiet' })}
            >
              {GALLERY.clear}
            </AppLink>
          )}
        </div>
      </form>
    </details>
  )
}

const asItIs = (draft: GallerySearch) => draft

/** A chip's words for a filter that is no list's value (#1102). */
function chipLabel(
  key: OtherFilter,
  search: GallerySearch,
  topRated: number,
): string {
  switch (key) {
    case 'nota':
      return GALLERY.chips.nota(search.nota ?? 0)
    case 'votos':
      return GALLERY.chips.votos(search.votos ?? 0)
    case 'classificacao':
      return GALLERY.chips.classificacao(search.classificacao ?? 'L')
    case 'oferta':
      return GALLERY.chips.oferta(offersOf(search))
    case 'ano':
      return GALLERY.chips.ano[search.ano ?? 'este']
    default:
      return listChipLabel(key, search, topRated)
  }
}

function listChipLabel(
  key: 'visto' | 'lista_id' | 'lista' | 'maior_nota',
  search: GallerySearch,
  topRated: number,
) {
  switch (key) {
    case 'visto':
      return search.visto === 'sim' ? GALLERY.seenYes : GALLERY.seenNo
    case 'lista_id':
      return GALLERY.filmList
    case 'lista':
      return GALLERY.watchlist
    case 'maior_nota':
      return GALLERY.topRated(topRated)
  }
}

/** Every filter on that is no list's value, each a chip with the query
 * without it (#1102): before, "Não vi" and "nota 8+" were only in the
 * sheet. */
const otherChips = (
  search: GallerySearch,
  topRated: number,
  quick: boolean,
): ReadonlyArray<OtherFilterChip<GallerySearch>> =>
  OTHER_FILTERS.filter(
    // Explorar's Já vi toggle says it in the row already (#1594): a chip
    // too showed the same filter twice.
    (key) => search[key] !== undefined && !(quick && key === 'visto'),
  ).map((key) => {
    const { [key]: _gone, ...without } = search
    return {
      key,
      label: chipLabel(key, search, topRated),
      without: without as GallerySearch,
    }
  })

/** The list groups Explorar's quick chips hold (#1478). */
const QUICK_GROUPS: readonly string[] = ['genres', 'decades', 'services']

/** How many filters are on that the quick chips do not show: Mais
 * filtros' count. */
function moreOn(search: GallerySearch): number {
  const state = galleryListState(search)
  const quick =
    QUICK_GROUPS.reduce(
      (n, group) =>
        n + Object.keys(state[group as keyof ListState] ?? {}).length,
      0,
    ) +
    (search.nota === undefined ? 0 : 1) +
    (search.visto === undefined ? 0 : 1)
  return filtersOn(search) - quick
}

/** Explorar's row of chips. On the phone it is one row that scrolls
 * sideways (#1558), so the first posters come up; from 560px it wraps.
 * The scroller is not positioned: a chip's menu, absolute, takes the
 * outer box as its containing block, so the scroller never clips it.
 * An edge that hides more chips fades (#1594, the segmented links' mask),
 * so a chip cut there reads as more to scroll; while a menu is open the
 * mask comes off, since it would cut the menu too. Before the script
 * (`wrap`: the server's page, and the first render) it wraps only where
 * the browser runs no script, so the plain form opens under its
 * disclosure, in the row; with the script on, the phone's row is one line
 * from the first paint, and the posters under it do not jump up when the
 * page hydrates (#1599: the wrapped row put the first poster 47px lower,
 * below the middle of the screen). */
function QuickRow({
  children,
  wrap = false,
  reserveBand = false,
}: {
  children: ReactNode
  wrap?: boolean
  reserveBand?: boolean
}) {
  const { ref, edges } = useHiddenEdges<HTMLDivElement>(!wrap)
  const [menu, setMenu] = useState(false)
  useEffect(() => {
    const row = ref.current
    if (wrap || !row) return
    // `toggle` does not bubble: listen in the capture phase.
    const toggled = () => setMenu(row.querySelector('details[open]') !== null)
    row.addEventListener('toggle', toggled, true)
    return () => row.removeEventListener('toggle', toggled, true)
  }, [ref, wrap])
  return (
    // FilterBand adds a row of chips (min-h-11 and py-2) on hydration.
    // Keep the results under the pointer while a click is in progress.
    <div className={cx('relative', reserveBand && 'scripting:pb-15')}>
      <div
        ref={ref}
        data-more={edges ?? undefined}
        style={menu ? undefined : fadeOf(edges)}
        className={cx(
          'flex items-start gap-2 py-2',
          wrap
            ? 'flex-wrap max-[559px]:scripting:-mx-4 max-[559px]:scripting:flex-nowrap max-[559px]:scripting:overflow-x-auto max-[559px]:scripting:px-4 max-[559px]:scripting:[scrollbar-width:none] max-[559px]:scripting:[&>*]:shrink-0'
            : 'overflow-x-auto [scrollbar-width:none] max-[559px]:-mx-4 max-[559px]:px-4 min-[560px]:flex-wrap min-[560px]:overflow-visible [&>*]:shrink-0',
        )}
      >
        {children}
      </div>
    </div>
  )
}

/** "Mais filtros": the sheet with everything the chips do not hold. */
function MoreFilters({ on, onOpen }: { on: number; onOpen: () => void }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className={cx(
        'inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-sm border-(length:--border-width-stroke) px-3 text-control-s focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink',
        on > 0
          ? 'border-brand-ink bg-brand-tint text-brand-ink'
          : 'border-line-strong bg-raised text-fg hover:border-fg',
      )}
    >
      <Icon name="filter" size={18} />
      {GALLERY.moreFilters}
      {on > 0 && <span className="tabular-nums">· {on}</span>}
    </button>
  )
}

type GalleryFilterBarProps = {
  options: GalleryView['options']
  search: GallerySearch
  onSearch?: (next: GallerySearch) => void
  /** Where the plain form goes: the rating mode's own page (#569). */
  path?: string
  /** Fields the form carries as they are (the kind, `pessoa`). */
  keep?: Readonly<Record<string, string>>
  /** Whose films the count is about, in the rating mode. */
  person?: string
  /** "Já vi?", "Na minha lista" and the streaming services. */
  marks?: boolean
  /** The shelves are on the page, "Os 250 de maior nota" with them. */
  shelves?: boolean
  /** What the count asks about a draft: the rating mode's "não vi". A
   * module's function, so the count is not asked again each render. */
  countOf?: (draft: GallerySearch) => GallerySearch
  noun?: { one: string; many: string; none?: string }
  /** Explorar's bar (#1478): Mais filtros first (#1558), which opens the
   * sheet in the middle with everything else, then the five quick chips. */
  quick?: boolean
  /** Ordenar (#1543) at the row's end: the rating mode's. Explorar puts
   * it beside the count (#1558). */
  sort?: boolean
  /** The address of a quick chip's choice: the rating mode's (#1508). */
  hrefOf?: HrefOf
}

// Já vi has its own toggle, so it alone never adds a row of chips.
const needsFilterBand = (
  search: GallerySearch,
  onSearch: GalleryFilterBarProps['onSearch'],
) =>
  onSearch !== undefined &&
  filtersOn(search) > (search.visto === undefined ? 0 : 1)

export function GalleryFilterBar(props: GalleryFilterBarProps): ReactNode {
  const { options, search, onSearch, noun, hrefOf, sort } = props
  const { flags, groupsOf, namedOf, learn, count } = useGalleryFilters(props)
  const { quick, marks } = flags
  const live = useHydrated()
  if (!live || !onSearch)
    return (
      <PlainGalleryBar
        {...props}
        flags={flags}
        groups={namedOf(galleryListState(search))}
      />
    )
  return (
    <ListFilterControls
      applied={search}
      groups={groupsOf}
      named={namedOf}
      opener={
        quick
          ? (open) => (
              <QuickRow>
                <MoreFilters on={moreOn(search)} onOpen={open} />
                <GalleryQuickFilters
                  sort={sort}
                  options={options}
                  search={search}
                  go={onSearch}
                  hrefOf={hrefOf}
                  marks={marks}
                />
              </QuickRow>
            )
          : undefined
      }
      sheet={
        quick
          ? {
              title: GALLERY.moreFilters,
              size: 'center',
              upTo: (draft) =>
                Object.keys(galleryListState(draft).services ?? {}).length > 0,
            }
          : undefined
      }
      listOf={galleryListState}
      withList={withListState}
      count={count}
      onApply={onSearch}
      onFound={learn}
      noun={noun}
      on={filtersOn}
      others={(applied) => otherChips(applied, options.topRated.size, quick)}
      extra={(draft, set) => (
        <>
          <Extras search={draft} set={set} marks={flags} />
          <GalleryOfferFilters search={draft} set={set} services={marks} />
        </>
      )}
    />
  )
}

function useGalleryFilters({
  options,
  search,
  marks = true,
  shelves = false,
  quick = false,
  person,
  countOf = asItIs,
}: GalleryFilterBarProps) {
  const { learned, learn } = useLearned(galleryListState(search))
  const only = marks ? LIST_GROUPS : LIST_GROUPS.filter((g) => g !== 'services')
  const namedOf = (state: ListState) =>
    listGroups(options, state, learned, only).map((group) =>
      group.id === 'services'
        ? { ...group, hint: GALLERY.servicesHint }
        : group,
    )
  const groupsOf = quick
    ? (state: ListState) =>
        namedOf(state).filter((group) => !QUICK_GROUPS.includes(group.id))
    : namedOf
  const flags = {
    marks,
    quick,
    shelves,
    topRated: options.topRated.size,
  }
  const count = useCallback(
    (draft: GallerySearch) =>
      readGalleryCount({
        data: { search: countOf(draft), ...(person && { pessoa: person }) },
      }),
    [person, countOf],
  )
  return { flags, groupsOf, namedOf, learn, count }
}

function PlainGalleryBar({
  options,
  search,
  onSearch,
  path = GALLERY_PATH,
  keep = {},
  sort,
  hrefOf,
  flags,
  groups,
}: GalleryFilterBarProps & {
  flags: Marks
  groups: PlainFiltersProps['groups']
}) {
  const { quick, marks } = flags
  const kept = new URLSearchParams(keep).toString()
  // The plain form sends every filter, the quick ones too: a GET form
  // replaces the whole query.
  const plain = (
    <PlainFilters
      groups={groups}
      search={search}
      path={path}
      keep={keep}
      marks={{ ...flags, quick: false }}
      cleared={kept === '' ? path : `${path}?${kept}`}
      summary={quick ? GALLERY.moreFilters : undefined}
    />
  )
  if (!quick) return plain
  return (
    <QuickRow wrap reserveBand={needsFilterBand(search, onSearch)}>
      {plain}
      <GalleryQuickFilters
        sort={sort}
        options={options}
        search={search}
        hrefOf={hrefOf}
        marks={marks}
      />
    </QuickRow>
  )
}

// The Galeria's Indicação (#567): in a poster's "…" menu, one row per open Session where she is a Presente, which
// nominates the film for it (#506); with no open Session, "Nova Sessão com este", the form with the Parecido filled
// (#473), a link that works without the script.

/** What a poster's menu needs for the Indicação. */
interface NominateMenu {
  readonly sessions: ReadonlyArray<NominationSession>
  /** Nominates it for a Session; none before the script. */
  readonly onNominate?: (session: string) => void
}

/** The menu's rows: a Session each, or "Nova Sessão com este". */
function NominateRows({
  film,
  sessions,
  onNominate,
}: {
  film: GalleryFilm
  sessions: ReadonlyArray<NominationSession>
  /** Nominates it for a Session; none before the script. */
  onNominate?: (session: string) => void
}) {
  if (sessions.length === 0)
    return (
      <AppLink href={newSessionLike(film.id)} className={MENU_ROW}>
        {GALLERY.newSessionLike}
      </AppLink>
    )
  if (!onNominate) return null
  return (
    <div role="group" aria-labelledby={`indicar-${film.id}`}>
      <p id={`indicar-${film.id}`} className={MENU_LABEL}>
        {GALLERY.nominate}
      </p>
      {sessions.map((session) => (
        <button
          key={session.id}
          type="button"
          onClick={() => onNominate(session.id)}
          className={MENU_ROW}
        >
          {GALLERY.nominateTo(weekdayDate(session.date), session.others)}
        </button>
      ))}
    </div>
  )
}

// A poster of the Galeria (#556, #562, redrawn in #992): the poster card of
// the design system that opens the film's page (`/filme/<id>`), the "Já vi"
// seal with her Nota, and under it the one-tap "Já vi", which opens the
// 1–10 strip (`SeenSheet`, at the foot of the screen), "Desfazer" for what
// she has just said, "Quero ver" (#566; a bookmark beside "Já vi" and a
// seal on the poster since #1043), and the "…" menu, where the Indicação
// (#567, `NominateRows`) joins "Abrir a página do filme". The strip needs the script, as the rating
// mode's does (#569): without it, no "Já vi"; the menu is a `<details>` and
// works, opening under the "…" (`sideOf`). "Já vi", "Desfazer" and "…" are
// each a 44px tall target (#931). With the JavaScript, a tap on
// the poster opens the film's sheet over the grid (#990, `FilmSheetHost`);
// without it, the page. Since #1368 every card has the same three slots,
// icons whatever its state, so a row of the grid lines its actions up on
// one line, 38px wide each to fit a phone's third: Já vi (the eye in every
// view since #1651; her Nota is the seal's), which "Desfazer" takes the
// place of while there is something to take back; the bookmark, filled
// while the film is on a list and the only mark of it (#1651: no seal on
// the poster repeats it; a film only an imported list has keeps its
// filled bookmark, which does nothing); and the "…". Under the Nota
// prevista order, a line under the facts says it and how sure it is,
// "previsto 8,5 · 80%" (#1702).

/** A poster's width on the Galeria's grid (3 columns, 4 from 560px, 5
 * from 1040px), for its `srcset`; the rating mode's grid is the same. */
export const GALLERY_SIZES =
  '(min-width: 1040px) 160px, (min-width: 560px) 22vw, 31vw'

/** The address of a film's page. */
const filmPath = (id: string) => `/filme/${encodeURIComponent(id)}`

type Mark = number | 'seen' | null

/** Her own mark over the poster's foot: neutral, not the app's light
 * (amber) nor a choice to act on (red). At the foot, never the top, where
 * a poster without art sets its title (#1297). A phone tile holds only
 * "✓ 6" on one line (#1426): the check and her Nota; the whole "Já vi ·
 * 6 de 10" is for a screen reader, and the sheet says it in full. */
export function SeenSeal({
  mark,
  children,
}: {
  mark: number | 'seen'
  children: string
}) {
  return (
    <span className="absolute right-1.5 bottom-1.5 inline-flex items-center gap-1 rounded-xs border border-line bg-raised px-1.5 py-0.5 font-ui text-overline whitespace-nowrap text-fg tabular-nums">
      <Icon name="check" size={12} />
      {mark !== 'seen' && (
        <span aria-hidden="true">{String(mark).replace('.', ',')}</span>
      )}
      <span className="sr-only">{children}</span>
    </span>
  )
}

/** A film only an imported list has (#566): the menu says the service to
 * remove it at. */
function ImportedList({ list }: { list: string | null }) {
  if (list === null || list === 'filmes') return null
  return (
    <p className="flex flex-col px-3 py-2">
      <span className="text-control-m text-fg">{GALLERY.onImported(list)}</span>
      <span className="text-caption text-fg-2">{GALLERY.removeAt(list)}</span>
    </p>
  )
}

/** One icon slot of a card's row (#1368): 44px tall, 38px wide, so three
 * fit a phone's column of the grid on one line. */
const SLOT =
  'inline-flex h-11 w-9.5 cursor-pointer items-center justify-center rounded-full transition-colors duration-(--duration-state) hover:bg-sunken focus-visible:outline-2 focus-visible:outline-brand-ink'

/** "Quero ver" (#566), out of the "…" menu since #1043: the bookmark
 * beside "Já vi", a toggle for her Lista do filmes, filled while on it.
 * A film only an imported list has gets none: the menu says where to
 * take it off. */
function WantToWatch({
  list,
  rated,
  onList,
}: {
  list: string | null
  /** She gave it a Nota: no "Quero ver" to put it on her list (#1558);
   * one already there still comes off. */
  rated: boolean
  onList?: () => void
}) {
  const on = list === 'filmes'
  if ((list !== null && !on) || (on && !onList))
    // An imported list's film, or hers before the script: the slot stays,
    // the bookmark filled, the only mark of the list on the card (#1651),
    // and the "…" says where to take an imported one off.
    return (
      <span className={cx(SLOT, 'cursor-default text-fg-2')}>
        <Icon name="bookmark" size={20} filled />
        <span className="sr-only">{GALLERY.onMyList}</span>
      </span>
    )
  if (!onList) return null
  if (rated && !on) return null
  return (
    <>
      <button
        type="button"
        aria-pressed={on}
        aria-label={GALLERY.wantToWatch}
        onClick={onList}
        className={cx(SLOT, 'text-brand-ink')}
      >
        <Icon name="bookmark" size={20} filled={on} />
      </button>
      {on && <span className="sr-only">{GALLERY.onMyList}</span>}
    </>
  )
}

/** Where the menu opens, under the "…" (#970). Below 560px, across the
 * whole grid (the `<ul>` is its containing block, the poster is not
 * positioned there), so no poster's menu runs past the screen at 360px
 * and its long rows wrap. From 560px, on the poster: from its left edge
 * on the left half of the row (4 columns, 5 from 1040px, as `Grid` lays
 * them), from its right edge on the right half. */
function sideOf(n: number) {
  const left = (columns: number) =>
    ((n - 1) % columns) + 1 <= Math.ceil(columns / 2)
  return [
    'max-[559px]:inset-x-0',
    left(4)
      ? 'min-[560px]:max-[1039px]:left-0'
      : 'min-[560px]:max-[1039px]:right-0',
    left(5) ? 'min-[1040px]:left-0' : 'min-[1040px]:right-0',
  ].join(' ')
}

type ActionsProps = {
  film: GalleryFilm
  n: number
  list: string | null
  nominate?: NominateMenu
}

/** The "…" menu. It closes once a row acted (#1043); while closed, its
 * rows are not there at all, so nothing nameless sits in the card. */
function Actions({ film, n, list, nominate }: ActionsProps) {
  const details = useRef<HTMLDetailsElement | null>(null)
  const [open, setOpen] = useState(false)
  const live = useHydrated()
  const close = () => {
    if (details.current) details.current.open = false
  }
  const onNominate = nominate?.onNominate
  return (
    <details
      ref={(element) => {
        details.current = element
        return closeOnOutside(element)
      }}
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary
        className={cx(
          SLOT,
          'list-none text-fg-2 hover:text-fg [&::-webkit-details-marker]:hidden',
        )}
      >
        <Icon name="more" size={22} />
        <span className="sr-only">{GALLERY.actions}</span>
      </summary>
      {(open || !live) && (
        <div
          className={cx(
            'absolute z-20 mt-1 min-[560px]:w-max min-[560px]:max-w-80',
            MENU_PANEL,
            sideOf(n),
          )}
        >
          <ImportedList list={list} />
          {nominate && (
            <NominateRows
              film={film}
              sessions={nominate.sessions}
              onNominate={
                onNominate &&
                ((session) => {
                  close()
                  onNominate(session)
                })
              }
            />
          )}
          <AppLink href={filmPath(film.id)} className={MENU_ROW}>
            {GALLERY.openFilm}
          </AppLink>
        </div>
      )}
    </details>
  )
}

type RowProps = {
  film: GalleryFilm
  n: number
  mark: Mark
  open: boolean
  list: string | null
  onSeen?: () => void
  onUndo?: () => void
  onList?: () => void
  nominate?: NominateMenu
}

/** Já vi, or Desfazer while there is something to take back, the
 * bookmark and the "…" menu, under the card. */
function Row({
  film,
  n,
  mark,
  open,
  list,
  onSeen,
  onUndo,
  onList,
  nominate,
}: RowProps) {
  return (
    // At the card's foot: a one-line title and a two-line one leave the
    // row's actions on one line across the grid (#1297).
    <div className="-mx-1 mt-auto flex items-center pt-1">
      {onUndo ? (
        <button
          type="button"
          onClick={onUndo}
          aria-label={GALLERY.undo}
          className={cx(SLOT, 'text-fg')}
        >
          <Icon name="undo" size={20} />
        </button>
      ) : (
        onSeen && (
          <button
            type="button"
            aria-expanded={open}
            aria-label={GALLERY.seenButton(film.title, mark)}
            onClick={onSeen}
            className={cx(SLOT, mark === null ? 'text-fg-2' : 'text-fg')}
          >
            <Icon name="eye" size={20} />
          </button>
        )
      )}
      <span className="ml-auto flex items-center">
        <WantToWatch
          list={list}
          rated={typeof mark === 'number'}
          onList={onList}
        />
        <Actions film={film} n={n} list={list} nominate={nominate} />
      </span>
    </div>
  )
}

function GalleryPoster({
  film,
  n,
  anchor,
  mark,
  open = false,
  list,
  onSeen,
  onUndo,
  onList,
  nominate,
}: GalleryPosterProps) {
  return (
    <div
      id={anchor}
      className="flex h-full min-w-0 flex-col font-ui text-fg min-[560px]:relative"
    >
      <GalleryPosterLink film={film} n={n} mark={mark} open={open} />
      <Row
        film={film}
        n={n}
        mark={mark}
        open={open}
        list={list}
        onSeen={onSeen}
        onUndo={onUndo}
        onList={onList}
        nominate={nominate}
      />
    </div>
  )
}

type GalleryPosterProps = {
  film: GalleryFilm
  /** Its place in the grid, from 1. */
  n: number
  /** Its id, where the focus goes after "Mais filmes". */
  anchor?: string
  /** The seal: her Nota, `seen` without one, or null. */
  mark: Mark
  /** Its strip is open. */
  open?: boolean
  /** Opens its strip; none before the script. */
  onSeen?: () => void
  /** Takes back what she has just said of it. */
  onUndo?: () => void
  /** The list it is on now (#566): `filmes`, a service, or null. */
  list: string | null
  /** Puts it on her Lista do filmes or takes it off; none before the
   * script. */
  onList?: () => void
  /** The Indicação's rows (#567); none, no rows. */
  nominate?: NominateMenu
}
function GalleryPosterLink({
  film,
  n,
  mark,
  open,
}: Pick<GalleryPosterProps, 'film' | 'n' | 'mark' | 'open'>) {
  // Under the Nota prevista order, her previsto takes the IMDb's place
  // (#1703).
  const facts = [
    film.year === null ? null : String(film.year),
    film.rating === null || film.predicted !== undefined
      ? null
      : GALLERY.imdb(film.rating),
  ].filter((fact) => fact !== null)
  const onOpen = useFilmLinkClick(film.id)
  return (
    <AppLink
      href={filmPath(film.id)}
      onClick={onOpen}
      aria-label={GALLERY.poster(film.title, film.year)}
      className="group block rounded-md text-fg no-underline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand-ink"
    >
      <div className="relative">
        <Poster
          src={film.poster}
          title={film.title}
          sizes={GALLERY_SIZES}
          priority={n === 1}
          className={cx(
            'transition-transform duration-(--duration-state) ease-(--ease-house) group-active:scale-[0.98]',
            open && 'outline-2 outline-offset-2 outline-brand-ink',
          )}
        />
        {mark !== null && (
          <SeenSeal mark={mark}>{GALLERY.stamp(mark)}</SeenSeal>
        )}
      </div>
      <span className="mt-2 line-clamp-2 text-title-s font-stretch-semi-condensed">
        {film.title}
      </span>
      {facts.length > 0 && (
        <span className="mt-0.5 block text-caption text-fg-2 tabular-nums">
          {facts.join(' · ')}
        </span>
      )}
      {film.predicted && (
        <span className="mt-0.5 block text-caption tabular-nums">
          <PredictedFact
            value={film.predicted.value}
            confidence={film.predicted.confidence}
          />
        </span>
      )}
    </AppLink>
  )
}

/** The foot of the screen where an open strip or a refusal sits: the
 * raised tone, the sheet's rounded top, over the safe area. */
export const FOOT =
  'sticky bottom-0 z-10 -mx-4 flex flex-col gap-3 rounded-t-lg border-x border-t border-line bg-raised px-4 pt-3 pb-bar-safe font-ui text-fg min-[900px]:mx-0'

/** The open poster's 1–10 strip at the foot of the screen, and why the
 * last post wrote nothing. */
function SeenSheet({
  film,
  mark,
  refused,
  onSay,
  onClose,
}: {
  film: GalleryFilm | null
  mark: Mark
  refused: string | null
  onSay: (said: SeenSaid) => void
  onClose: () => void
}) {
  if (film === null && refused === null) return null
  return (
    <div data-action-bar="" className={FOOT}>
      {refused !== null && (
        <p role="status" className="text-body-m font-semibold">
          {refused}
        </p>
      )}
      {film !== null && (
        <RatingStrip
          key={film.id}
          title={film.title}
          value={mark ?? undefined}
          onRate={onSay}
          onClose={onClose}
        />
      )}
    </div>
  )
}

// The Galeria's editorial shelves (#658, map #461): not a page of their own, but a row of links that open the Galeria
// filtered by a curated list, an award or the top rated. A shelf is on when the address says exactly its filters;
// with the JavaScript (`go`), a tap goes there without loading the page again. On the phone the row scrolls sideways
// under the Filmes · Séries switch (#992); the shelf on now sits on the velvet's tint with a check, said by
// `aria-current` too. From 900px the row wraps; below, a mouse drags it (shadcn's Carousel, #1337). The rating mode
// (#1508) links them to its own page (`hrefOf`) and puts its Sagas shelf first (`lead`).

/** A shelf of the page's own, before the editorial ones. */
type LeadShelf = {
  readonly label: string
  readonly href: string
  readonly current: boolean
  readonly go?: () => void
}

type GalleryShelvesProps = {
  search: GallerySearch
  /** How many films "Os 250 de maior nota" holds (`[stats]`). */
  topRated: number
  go?: (next: GallerySearch) => void
  hrefOf?: (next: GallerySearch) => string
  lead?: LeadShelf
}

export function GalleryShelves({
  search,
  topRated,
  go,
  hrefOf = galleryHref,
  lead,
}: GalleryShelvesProps) {
  const here = hrefOf(search)
  const shelves: LeadShelf[] = [
    ...(lead ? [lead] : []),
    ...shelvesOf(GALLERY.topRated(topRated)).map((shelf) => {
      const href = hrefOf(shelf.search)
      return {
        label: shelf.label,
        href,
        current: lead?.current !== true && href === here,
        go: go && (() => go(shelf.search)),
      }
    }),
  ]
  return (
    <nav aria-label={GALLERY.shelves} className="font-ui">
      <Carousel wrapsWide>
        <CarouselContent variant="links">
          {shelves.map((shelf) => {
            const { href, current } = shelf
            const tap = shelf.go
            return (
              <CarouselItem key={href}>
                <AppLink
                  href={href}
                  aria-current={current ? 'page' : undefined}
                  onClick={
                    tap &&
                    ((event) => {
                      event.preventDefault()
                      tap()
                    })
                  }
                  className={
                    current
                      ? 'inline-flex min-h-11 items-center gap-1.5 rounded-md border border-brand-ink bg-brand-tint px-3.5 text-control-s font-bold text-brand-ink no-underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink'
                      : 'inline-flex min-h-11 items-center gap-1.5 rounded-md border border-line-strong bg-raised px-3.5 text-control-s text-fg no-underline transition-colors duration-(--duration-state) hover:border-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink'
                  }
                >
                  {current && <Icon name="check" size={16} />}
                  {shelf.label}
                </AppLink>
              </CarouselItem>
            )
          })}
        </CarouselContent>
      </Carousel>
    </nav>
  )
}

// Explorar's search box (#1478): the title search over the grid. It adds to the filters on, and filters the grid as
// she types, a beat after the last key, in place (`go`, which replaces the address, so Back leaves Explorar instead
// of walking each letter). Before the JavaScript it is a GET form to Explorar that carries the filters on as hidden
// fields. The rating mode (#1508) sends it to its own page (`hrefOf`).

/** How long the grid waits after the last key. */
const TYPE_DELAY = 300

/** The query's fields but the title search, as the form's hidden inputs. */
function queryFields(
  search: GallerySearch,
  hrefOf: (next: GallerySearch) => string,
): [string, string][] {
  const { q: _q, ...rest } = search
  return [...new URLSearchParams(hrefOf(rest).split('?')[1] ?? '')]
}

/** The text in the box: hers while she types; the address's when it
 * changes from elsewhere (the kind's switch, "buscar sem os filtros"). */
function useBoxText(q: string) {
  const [text, setText] = useState(q)
  const [seen, setSeen] = useState(q)
  if (seen !== q) {
    setSeen(q)
    setText(q)
  }
  return [text, setText] as const
}

type GalleryTitleSearchProps = {
  search: GallerySearch
  /** Goes to the Galeria of `next`, in place of the address. */
  go?: (next: GallerySearch) => void
  /** The address of a query: the Galeria's, or the rating mode's. */
  hrefOf?: (next: GallerySearch) => string
}

export function GalleryTitleSearch({
  search,
  go,
  hrefOf = galleryHref,
}: GalleryTitleSearchProps) {
  const { text, type, send, clear } = useTitleSearch(search, go)
  return (
    <form
      ref={controlValues(queryFields(search, hrefOf))}
      role="search"
      method="get"
      action={hrefOf({}).split('?')[0] ?? GALLERY_PATH}
      className="flex min-w-0 flex-1 items-end gap-1"
      onSubmit={
        go &&
        ((event) => {
          event.preventDefault()
          send(text)
        })
      }
    >
      <div className="min-w-0 flex-1">
        <TextField
          type="search"
          name="q"
          icon="search"
          label={GALLERY.search}
          hideLabel
          placeholder={GALLERY.searchPlaceholder}
          autoComplete="off"
          enterKeyHint="search"
          value={text}
          onChange={(event) => type(event.target.value)}
          onKeyDown={(event) => {
            // Enter searches at once, without waiting for the pause.
            if (!go || event.key !== 'Enter') return
            event.preventDefault()
            send(event.currentTarget.value)
          }}
        />
      </div>
      {go && text !== '' && (
        <IconButton icon="close" label={GALLERY.clearSearch} onClick={clear} />
      )}
    </form>
  )
}

function useTitleSearch(
  search: GallerySearch,
  go: GalleryTitleSearchProps['go'],
) {
  const [text, setText] = useBoxText(search.q ?? '')
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  const send = (value: string) => {
    clearTimeout(timer.current)
    const { q: _q, ...rest } = search
    const q = value.trim()
    go?.(q === '' ? rest : { ...rest, q })
  }
  const type = (value: string) => {
    setText(value)
    clearTimeout(timer.current)
    timer.current = setTimeout(() => send(value), TYPE_DELAY)
  }
  const clear = () => {
    setText('')
    send('')
  }
  return { text, type, send, clear }
}

// Explorar is the Galeria (#556, map #452; #1478): the whole Catálogo as
// a grid of tapes, each opening the film's sheet (#990), under Explorar's
// tabs (Catálogo, Lançamentos, Chegou). On top, the title search, which
// adds to the filters, and Filmes · Séries beside it (on the phone too,
// #1599, with the phone's tighter gaps, so the first poster sits in the
// first half of a 390×844 screen); then the Destaques, a row of chips; then the bar that sticks to
// the top, with Mais filtros first and the five quick filters, one row
// that scrolls sideways on the phone (#1558), and the chips of what is
// on. Ordenar (#1543) sits beside the count, so the first posters come up
// on a phone's first screen. The filters live in the address, so a filtered
// Galeria is a link, and a change applies at once. Over the covers, the
// people the search finds; beside the count, Dar notas, and under the
// Nota prevista order, which films it ranks. The grid grows
// as it scrolls (#894): the next page comes when its end nears the
// screen, and only the rows near the screen are drawn. "Mais filmes" at
// the foot asks for the page by hand, by keyboard, and puts the focus on
// its first poster. A change of filters keeps the page (#1040): while the
// new list comes, the count and the grid are skeletons, and the rest
// stays. The bar that sticks takes the whole width, on the canvas, so the
// posters pass under it.

/** The words of the page's kind: films or Séries de TV (#531). */
const wordsOf = (search: GallerySearch) =>
  search.tipo === 'serie'
    ? {
        list: GALLERY.shows,
        more: GALLERY.moreShows,
        empty: GALLERY.showsEmpty,
        emptyHint: GALLERY.showsEmptyHint,
      }
    : {
        list: GALLERY.films,
        more: GALLERY.more,
        empty: GALLERY.empty,
        emptyHint: GALLERY.emptyHint,
      }

/** The query with only its kind: the plain Galeria of that kind. */
const kindOnly = (search: GallerySearch): { tipo?: 'serie' } =>
  search.tipo === undefined ? {} : { tipo: search.tipo }

/** The anchor of the `n`th poster, from 1: the focus after "Mais filmes". */
const posterAnchor = (n: number) => `filme-${n}`

/** The grid's columns, as its classes lay them out. */
const COLUMNS: GridColumns = [
  { from: 0, count: 3 },
  { from: 560, count: 4 },
  { from: 1040, count: 5 },
]

/** A row of cards before it is measured: the 2:3 poster, its lines and
 * the row of actions. */
const POSTER_ROW = 270

/** "Mais filmes" (or "Mais séries", `more`), or "Procurar mais" when the
 * streaming filter stopped at the reach before the page was full (#559). */
const moreWords = (stopped: boolean, more: string) => ({
  more: stopped ? GALLERY.lookMore : more,
  loading: GALLERY.loadingMore,
  failed: GALLERY.moreFailed,
  retry: GALLERY.retry,
})

type GridProps = {
  films: GalleryView['films']
  /** "Filmes" or "Séries". */
  label: string
  seen: SeenMarks
  lists: WatchlistMarks
  /** The script is on and can post a Já vi, a "Quero ver" and an
   * Indicação. */
  live: {
    readonly seen: boolean
    readonly list: boolean
    readonly nominate: boolean
  }
  /** Her open Sessions (#567); none, no Indicação rows. */
  sessions: ReadonlyArray<NominationSession> | undefined
  nominations: Nominations
  /** The poster whose link takes the focus once it is on the page: the
   * first one "Mais filmes" added. */
  focusOn: number | null
  /** The end of the grid nears the screen. */
  onEnd?: () => void
}

/** The poster "Mais filmes" asked for, once: the virtual grid draws its
 * row a frame or two after the page arrives, so wait for it (#1041). */
function useFocusPoster(films: readonly unknown[], focusOn: number | null) {
  const focused = useRef<number | null>(null)
  useEffect(() => {
    if (focusOn === null || focused.current === focusOn) return
    if (focusOn > films.length) return
    let frame = 0
    const tries = { left: 60 }
    const attempt = () => {
      const target = document.querySelector<HTMLElement>(
        `#${posterAnchor(focusOn)} a`,
      )
      if (target) {
        focused.current = focusOn
        target.focus()
      } else if (tries.left-- > 0) frame = requestAnimationFrame(attempt)
    }
    attempt()
    return () => cancelAnimationFrame(frame)
  }, [films, focusOn])
}

function Grid({
  films,
  label,
  focusOn,
  onEnd,
  seen,
  lists,
  live,
  sessions,
  nominations,
}: GridProps) {
  useFocusPoster(films, focusOn)
  return (
    <VirtualGrid
      items={films}
      keyOf={(film) => film.id}
      columns={COLUMNS}
      estimateRow={POSTER_ROW}
      onEnd={onEnd}
      label={label}
      className="relative grid grid-cols-3 gap-x-3 gap-y-5 min-[560px]:grid-cols-4 min-[1040px]:grid-cols-5"
      renderItem={(film, i) => (
        <GalleryPoster
          film={film}
          n={i + 1}
          anchor={posterAnchor(i + 1)}
          mark={seen.markOf(film)}
          open={seen.open?.id === film.id}
          list={lists.listOf(film)}
          onSeen={live.seen ? () => seen.setOpen(film) : undefined}
          onList={live.list ? () => void lists.toggle(film) : undefined}
          nominate={
            sessions && {
              sessions,
              onNominate: live.nominate
                ? (session) => void nominations.nominate(film, session)
                : undefined,
            }
          }
          onUndo={
            seen.undoOf(film).length > 0
              ? () => void seen.undo(film)
              : undefined
          }
        />
      )}
    />
  )
}

/** A link that, with the JavaScript (`go`), goes there without loading
 * the page again. */
function GoLink({
  href,
  go,
  className,
  children,
}: {
  href: string
  go?: () => void
  className: string
  children: ReactNode
}) {
  return (
    <AppLink
      href={href}
      onClick={
        go &&
        ((event) => {
          event.preventDefault()
          go()
        })
      }
      className={className}
    >
      {children}
    </AppLink>
  )
}

/** Under a streaming service the total is unknown (#559). */
function SortCaption({
  gallery,
  search,
}: {
  gallery: GalleryView
  search: GallerySearch
}) {
  const { streaming } = gallery
  const order = search.ordem ?? 'votos'
  const caption = [
    streaming && GALLERY.looked(streaming.looked, order),
    order === 'prevista' &&
      (gallery.computing === true
        ? GALLERY.predictedComputing
        : GALLERY.predictedRated),
    order === 'nota' &&
      (search.votos === undefined
        ? GALLERY.ratingFloor(gallery.options.topRated.minVotes)
        : GALLERY.ratingOrder),
  ]
    .filter(Boolean)
    .join('. ')
  return caption ? (
    <p aria-live="polite" className="font-ui text-caption text-fg-2">
      {caption}
    </p>
  ) : null
}

/** What the engine said about the filters: the streaming one off. */
function Warnings({ warnings }: { warnings: ReadonlyArray<string> }) {
  if (warnings.length === 0) return null
  return (
    <p role="status" className="font-ui text-caption text-fg-2">
      {warnings.join(' ')}
    </p>
  )
}

/** No film on the page, and the way back to the whole Galeria of its
 * kind; under a streaming service that stopped at the reach, none found
 * yet. */
function Empty({
  search,
  stopped,
  go,
}: {
  search: GallerySearch
  stopped: boolean
  go?: (next: GallerySearch) => void
}) {
  const words = wordsOf(search)
  // A search with filters on, nothing left: the search alone (#1478).
  const searched = search.q !== undefined && filtersOn(search) > 0 && !stopped
  const target = searched ? searchOnly(search) : kindOnly(search)
  return (
    <EmptyState
      icon={searched ? 'search' : 'filter'}
      title={
        stopped
          ? GALLERY.emptySoFar
          : searched
            ? GALLERY.searchEmpty(search.q ?? '')
            : words.empty
      }
      action={
        <GoLink
          href={galleryHref(target)}
          go={go && (() => go(target))}
          className={buttonClass({ variant: 'secondary' })}
        >
          {searched ? GALLERY.searchWithoutFilters : GALLERY.clear}
        </GoLink>
      }
    >
      {stopped
        ? GALLERY.emptySoFarHint
        : searched
          ? GALLERY.searchEmptyHint
          : words.emptyHint}
    </EmptyState>
  )
}

/** The people the title search finds (#1478), each a link to her page
 * with her main role, in a small row over the covers. */
function PeopleRow({ people }: { people: GalleryView['people'] }) {
  if (people === undefined || people.length === 0) return null
  return (
    <nav aria-label={GALLERY.people} className="-mx-4 overflow-x-auto px-4">
      <ul className="flex gap-2">
        {people.map((person) => (
          <li key={person.id} className="shrink-0">
            <AppLink
              href={`/nome/${person.id}`}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-line bg-raised px-3.5 text-control-s text-fg no-underline hover:border-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink"
            >
              <span className="font-bold">{person.name}</span>
              <span className="text-fg-2">
                {CATALOG_SEARCH.links[person.role]}
              </span>
            </AppLink>
          </li>
        ))}
      </ul>
    </nav>
  )
}

// The mode switch (#1803): Explorar and Dar notas, its rating mode, in the same place on both, at the right of the
// title. Each is a link to the other's address with the same search, filters, Destaques and order (`rateModeHref`,
// `exploreModeHref`), so it works before the JavaScript and the browser's Back walks back through the switches.

export function ModeSwitch({
  current,
  explore,
  rate,
}: {
  current: 'explore' | 'rate'
  /** Explorar's address of the query on now. */
  explore: string
  /** Dar notas' address of it. */
  rate: string
}) {
  return (
    <div className="w-max">
      <SegmentedLinks
        label={GALLERY.modes.label}
        scroll
        options={[
          {
            href: explore,
            label: GALLERY.modes.explore,
            current: current === 'explore',
          },
          {
            href: rate,
            label: GALLERY.modes.rate,
            current: current === 'rate',
          },
        ]}
      />
    </div>
  )
}

function Unavailable({ arrivals }: { arrivals: boolean }) {
  return (
    <Page>
      <ExploreTabs current="catalog" arrivals={arrivals} />
      <EmptyState icon="alert" title={GALLERY.unavailable}>
        {GALLERY.unavailableHint}
      </EmptyState>
    </Page>
  )
}

/** The screen's column, on the design system's canvas. */
function Page({ children }: { children: ReactNode }) {
  return (
    <div className="bg-canvas font-ui text-fg">
      <main className="mx-auto flex w-full max-w-page flex-col gap-3 px-4 pt-2 pb-10 min-[560px]:gap-4 min-[900px]:max-w-wide min-[900px]:pt-6">
        {children}
      </main>
    </div>
  )
}

/** What the posters post, and whether the script is on to post it. */
function usePosterActions(
  sendSeen: SendSeen | undefined,
  sendWatchlist: SendWatchlist | undefined,
  sendNominate: SendNominate | undefined,
) {
  const hydrated = useHydrated()
  return {
    live: {
      seen: hydrated && sendSeen !== undefined,
      list: hydrated && sendWatchlist !== undefined,
      nominate: hydrated && sendNominate !== undefined,
    },
    seen: useSeenMarks(sendSeen),
    lists: useWatchlistMarks(sendWatchlist),
    nominations: useNominations(sendNominate),
  }
}

/** The foot of the screen: the open poster's strip, and the last post's
 * refusal or the Indicação's reply. */
function Sheet({
  seen,
  lists,
  nominations,
}: {
  seen: SeenMarks
  lists: WatchlistMarks
  nominations: Nominations
}) {
  const status =
    (seen.refused && GALLERY.seenRefusals[seen.refused]) ??
    (lists.refused && GALLERY.listRefusals[lists.refused]) ??
    nominations.reply
  return (
    <SeenSheet
      film={seen.open}
      mark={seen.open && seen.markOf(seen.open)}
      refused={status}
      onSay={(said) => seen.open && void seen.say(seen.open, said)}
      onClose={() => seen.setOpen(null)}
    />
  )
}

/** The count and the grid while a change of filters is on its way. */
function PendingResults({ label }: { label: string }) {
  return (
    <section
      aria-label={label}
      aria-busy="true"
      className="flex min-w-0 flex-col gap-4"
    >
      <p className="font-ui text-control-m">
        <span className="sr-only">{GALLERY.counting}</span>
        <SkeletonText width="40%" />
      </p>
      <div className="grid grid-cols-3 gap-x-3 gap-y-5 min-[560px]:grid-cols-4 min-[1040px]:grid-cols-5">
        {Array.from({ length: 9 }, (_, i) => (
          <PosterCardSkeleton key={i} />
        ))}
      </div>
    </section>
  )
}

type ResultsProps = {
  gallery: GalleryView
  search: GallerySearch
  go?: (next: GallerySearch) => void
  more?: MorePages
  seen: SeenMarks
  lists: WatchlistMarks
  live: {
    readonly seen: boolean
    readonly list: boolean
    readonly nominate: boolean
  }
  sessions: ReadonlyArray<NominationSession> | undefined
  nominations: Nominations
}

function Results({
  gallery,
  search,
  go,
  more,
  seen,
  lists,
  live,
  sessions,
  nominations,
}: ResultsProps) {
  const [focusOn, setFocusOn] = useState<number | null>(null)
  const stopped = gallery.streaming?.stopped === true
  const words = wordsOf(search)
  // Scrolling asks for the next page, but not past a streaming page that
  // stopped at the reach (each looks up 200 films), nor again after one
  // that failed: those wait for the button.
  const auto = more && !stopped && !more.failed ? more.more : undefined
  return (
    <section
      aria-label={words.list}
      className="flex min-w-0 flex-col gap-3 min-[560px]:gap-4"
    >
      <PeopleRow people={gallery.people} />
      <ResultsHeader gallery={gallery} search={search} go={go} />
      <Warnings warnings={gallery.warnings ?? []} />
      {gallery.films.length === 0 ? (
        <Empty search={search} stopped={stopped} go={go} />
      ) : (
        <Grid
          films={gallery.films}
          label={words.list}
          focusOn={focusOn}
          onEnd={auto}
          seen={seen}
          lists={lists}
          live={live}
          sessions={sessions}
          nominations={nominations}
        />
      )}
      {gallery.more && more && (
        <LoadMore
          loading={more.loading}
          failed={more.failed}
          skeletons={stopped ? 0 : 4}
          words={moreWords(stopped, words.more)}
          onMore={() => {
            setFocusOn(gallery.films.length + 1)
            more.more()
          }}
        />
      )}
    </section>
  )
}

function ResultsHeader({
  gallery,
  search,
  go,
}: Pick<ResultsProps, 'gallery' | 'search' | 'go'>) {
  /* The count, and Ordenar at the end
          of the line (#1558), the chips' row above kept to the filters.
          Positioned: on the phone, Ordenar's menu spans this line. */
  return (
    <div className="flex flex-col gap-1">
      <div className="relative flex items-center gap-3">
        {!gallery.streaming && (
          <p
            aria-live="polite"
            className="font-ui text-control-m text-fg tabular-nums"
          >
            {GALLERY.count(gallery.total)}
          </p>
        )}
        <div className="ml-auto min-w-0">
          <GallerySortMenu search={search} go={go} end />
        </div>
      </div>
      <SortCaption gallery={gallery} search={search} />
    </div>
  )
}

/** "Filmes" and "Séries" (#531): links to the same filters of the other
 * kind, from the first page; the page's own is the current one. */
function KindSwitch({
  search,
  go,
}: {
  search: GallerySearch
  go?: (next: GallerySearch) => void
}) {
  const kinds = [
    [GALLERY.films, undefined],
    [GALLERY.shows, 'serie'],
  ] as const
  const targets = new Map(
    kinds.map(([, tipo]) => {
      const next = { ...search, tipo }
      return [galleryHref(next), gallerySearch(next)] as const
    }),
  )
  return (
    <SegmentedLinks
      label={GALLERY.kinds}
      options={kinds.map(([label, tipo]) => ({
        href: galleryHref({ ...search, tipo }),
        label,
        current: search.tipo === tipo,
      }))}
      go={
        go &&
        ((href) => {
          const next = targets.get(href)
          if (next) go(next)
        })
      }
    />
  )
}

/** Explorar's tabs, with the mode switch at the right of the title (#1803). */
function CatalogTabs({
  search,
  arrivals,
}: {
  search: GallerySearch
  arrivals: boolean
}) {
  return (
    <ExploreTabs
      current="catalog"
      arrivals={arrivals}
      aside={
        <ModeSwitch
          current="explore"
          explore={galleryHref(search)}
          rate={rateModeHref(search)}
        />
      }
    />
  )
}

function CatalogFilters({
  gallery,
  search,
  onSearch,
  arrivals,
}: {
  gallery: GalleryView
  search: GallerySearch
  onSearch: ((next: GallerySearch, replace?: boolean) => void) | undefined
  arrivals: boolean
}) {
  return (
    <>
      <CatalogTabs search={search} arrivals={arrivals} />
      {/* The search and Filmes · Séries on one row, also on the phone
          (#1599), so the first posters come into the first half of the
          screen. */}
      <div className="flex items-end gap-2 min-[900px]:gap-4">
        <GalleryTitleSearch
          search={search}
          go={onSearch && ((next) => onSearch(next, true))}
        />
        <div className="w-40 shrink-0 min-[900px]:w-64">
          <KindSwitch search={search} go={onSearch} />
        </div>
      </div>
      {/* The prizes and lists are of films: none under Séries (#1043). */}
      {search.tipo !== 'serie' && (
        <GalleryShelves
          search={search}
          topRated={gallery.options.topRated.size}
          go={onSearch}
        />
      )}
      <div className="sticky top-0 z-[5] -mx-4 border-b border-line bg-canvas px-4">
        <GalleryFilterBar
          options={gallery.options}
          search={search}
          keep={searchOnly(search) as Record<string, string>}
          onSearch={onSearch}
          shelves={search.tipo !== 'serie'}
          quick
          noun={
            search.tipo === 'serie'
              ? { one: 'série', many: 'séries', none: 'Nenhuma série' }
              : undefined
          }
        />
      </div>
    </>
  )
}

type GalleryScreenProps = {
  /** Null when the engine cannot run here. */
  gallery: GalleryView | null
  /** The next page; none, the grid holds what it has. */
  more?: MorePages
  /** The filters changed and their list is on its way: `gallery` is the
   * last one's, for the header; the grid waits. */
  pending?: boolean
  search: GallerySearch
  /** Goes to the Galeria of `next` without loading the page again;
   * `replace`, in place of the address (the search box as she types). */
  onSearch?: (next: GallerySearch, replace?: boolean) => void
  /** Explorar's Chegou tab: one of her Casas has Serviços (#1419). */
  arrivals?: boolean
  /** Posts a poster's Já vi (#562); none, no "Já vi". */
  sendSeen?: SendSeen
  /** Posts a poster's "Quero ver" (#566); none, no toggle. */
  sendWatchlist?: SendWatchlist
  /** The open Sessions where she is a Presente (#567). */
  sessions?: ReadonlyArray<NominationSession>
  /** Posts a poster's Indicação (#567); none, no Session rows. */
  sendNominate?: SendNominate
}

export function GalleryScreen({
  gallery,
  more,
  pending = false,
  search,
  onSearch,
  sendSeen,
  sendWatchlist,
  sessions,
  sendNominate,
  arrivals = false,
}: GalleryScreenProps) {
  const { live, seen, lists, nominations } = usePosterActions(
    sendSeen,
    sendWatchlist,
    sendNominate,
  )
  if (gallery === null) return <Unavailable arrivals={arrivals} />
  return (
    <FilmSheetHost kind={search.tipo === 'serie' ? 'show' : 'film'}>
      <Page>
        <CatalogFilters
          gallery={gallery}
          search={search}
          onSearch={onSearch}
          arrivals={arrivals}
        />
        <div className="flex flex-col gap-3 min-[560px]:gap-4">
          {pending ? (
            <PendingResults label={wordsOf(search).list} />
          ) : (
            <Results
              gallery={gallery}
              search={search}
              go={onSearch}
              more={more}
              seen={seen}
              lists={lists}
              live={live}
              sessions={sessions}
              nominations={nominations}
            />
          )}
        </div>
        <Sheet seen={seen} lists={lists} nominations={nominations} />
      </Page>
    </FilmSheetHost>
  )
}

const GalleryFilmSheet = lazy(async () => ({
  default: (await import('./film-view')).GalleryFilmSheet,
}))

/** Opens a film's sheet over the screen; null where no sheet is set up. */
const OpenFilm = createContext<((id: string) => void) | null>(null)

/** The `onClick` of a link to a film's page (#990): where a sheet is set
 * up, a plain click opens it in place of the page; a click that asks for
 * a new tab or window (a modifier key, the middle button) is the link's. */
function useFilmLinkClick(id: string) {
  const open = useContext(OpenFilm)
  if (open === null) return undefined
  return (event: MouseEvent<HTMLAnchorElement>) => {
    if (
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    )
      return
    event.preventDefault()
    open(id)
  }
}

/** The film sheet for the links under it (`useFilmLinkClick`), of the
 * `kind` the screen lists. */
function FilmSheetHost({
  kind,
  children,
}: {
  kind?: 'film' | 'show'
  children: ReactNode
}) {
  const [film, setFilm] = useState<string | null>(null)
  // Back from a name in the sheet (#1534) opens it again on the film.
  // After the first render: the server's had no sheet.
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const kept = takeSheet()
      if (kept) setFilm(kept.film)
    })
    return () => cancelAnimationFrame(frame)
  }, [])
  return (
    <OpenFilm.Provider value={setFilm}>
      {children}
      {film !== null && (
        <Suspense fallback={null}>
          <GalleryFilmSheet
            key={film}
            id={film}
            kind={kind}
            onClose={() => setFilm(null)}
          />
        </Suspense>
      )}
    </OpenFilm.Provider>
  )
}
