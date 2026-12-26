import { stateWord } from '@filmes/finder/filter-cycle'
import type { Within } from '@filmes/finder/similar-list'
import {
  chipWords,
  chosenOf,
  otherChips,
  ratingChoices,
  seenChip,
  serviceChoices,
  listChoices,
  withAny,
  type ExploreChoice,
} from '@filmes/finder/explore-chrome'
import {
  galleryListState,
  type GallerySearch,
  galleryHref,
  withListState,
  LIST_GROUPS,
  type ListState,
} from '#/content/gallery-search'
import { useVisitorSignIn } from './visitor-sign-in'
import { GALLERY, listGroups } from './gallery-query'
import { Button } from './ds/button'
import { lazy, type ReactNode } from 'react'
import type { GalleryView } from '#/platform/people'
import { cx } from './ds/cx'
import { Icon } from './ds/icons'
import { Menu, MenuLink } from './ds/popover'
import { ListFilterControls, useLearned } from './list-filters'
import { ServiceLogo } from './explore-tabs'
import { ChipLink } from './explore-header'
import { buttonClass } from './ds/button-class'
import { FinderCardSkeleton } from './ds/finder-card'
import { SkeletonText } from './ds/skeleton'

// The filters and the count of Explorar's titles, for every list that has them: the Galeria's own screen is
// `gallery.tsx`, with the title's sheet, which has such a list in its Parecidos (#3841).

// Explorar's five most used filters (#1478): Gênero, Ano, Nota mínima, Onde assistir, each a chip that opens a
// small menu under it (`Menu`, shadcn's DropdownMenu, #2745), and Já vi, a chip that goes around in place (#3173: Já
// vi, Não vi, off). Every choice is a link to the Galeria with it (a list value one step
// along the cycle, #2941, a minimum, a mark); a tap (`go`) stays on the page and closes the menu. A chip with its filter on is on the
// velvet's tint and says what is on. The rating mode (#1508) has the same chips, its links to its own page (`hrefOf`),
// without Onde assistir and Já vi (`marks`): it shows only the films not seen, and the services would ask TMDB of
// each one.

/** The address of a choice: the Galeria's, or the rating mode's. */
export type HrefOf = (next: GallerySearch) => string

export type Choice<S = GallerySearch> = ExploreChoice<S>

type QuickMenuProps<S> = {
  name: string
  choices: readonly Choice<S>[]
  /** One value at a time: the first choice is "any". */
  single: boolean
  go?: (next: S) => void
  /** A line under the choices (the services' source). */
  foot?: ReactNode
  words?: string
  hrefOf?: (next: S) => string
  /** A narrower chip that gives way to its row, its words cut short
   * rather than wrapping the row (the Grade de sementes's, #1646). */
  dense?: boolean
  /** Under 900px the chip is a button that opens this in place of the
   * menu: Gênero's full screen (spec #2709 D7, #2717). */
  onPhone?: () => void
}

/** One chip and its menu. A `single` menu's first choice ("Todos",
 * "Tanto faz") is the filter off, so it never counts as on. `words` in
 * place of the chip's own. */
export function QuickMenu<S = GallerySearch>({
  name,
  choices,
  single,
  go,
  foot,
  words,
  hrefOf = galleryHref as (next: S) => string,
  dense = false,
  onPhone,
}: QuickMenuProps<S>) {
  const on = chosenOf(choices, single)
  if (choices.length === 0) return null
  const size = dense ? 'seat-dense' : 'seat'
  const text = words ?? chipWords(name, on, single)
  return (
    <>
      {onPhone && (
        <PhoneChip
          onOpen={onPhone}
          size={size}
          on={on.length > 0}
          text={text}
        />
      )}
      <Menu
        title={name}
        triggerClassName={cx(
          'group',
          buttonClass({
            size,
            selected: on.length > 0,
            className: 'max-w-full',
          }),
          onPhone && 'max-[900px]:hidden',
        )}
        trigger={
          <>
            <ChipText on={on.length > 0}>{text}</ChipText>
            <Icon
              name="chevronDown"
              size={16}
              className="-ml-0.5 shrink-0 transition-transform duration-(--duration-state) group-data-popup-open:rotate-180"
            />
          </>
        }
      >
        <QuickChoices choices={choices} go={go} hrefOf={hrefOf} />
        {foot && (
          <p className="px-3 pt-1 pb-2 text-caption text-fg-2">{foot}</p>
        )}
      </Menu>
    </>
  )
}

/** A chip's words, marked while it has a value on: Explorar's row keeps the
 * one she picks in sight (`usePickedInSight`). */
function ChipText({ on, children }: { on: boolean; children: string }) {
  return (
    <span data-on={on || undefined} className="max-w-[24ch] truncate">
      {children}
    </span>
  )
}

/** Under 900px, a chip that opens its facet's screen (#2717). */
function PhoneChip({
  onOpen,
  size,
  on,
  text,
}: {
  onOpen: () => void
  size: 'seat' | 'seat-dense'
  on: boolean
  text: string
}) {
  return (
    <Button
      type="button"
      onClick={onOpen}
      size={size}
      selected={on}
      className="max-w-full min-[900px]:hidden"
    >
      <ChipText on={on}>{text}</ChipText>
      <Icon name="chevronRight" size={16} className="-ml-0.5 shrink-0" />
    </Button>
  )
}

function QuickChoices<S>({
  choices,
  go,
  hrefOf,
}: Pick<QuickMenuProps<S>, 'choices' | 'go'> & {
  hrefOf: (next: S) => string
}) {
  return (
    <>
      {choices.map((choice) => (
        <MenuLink
          key={choice.key}
          href={hrefOf(choice.next)}
          current={choice.on}
          onClick={
            go &&
            ((event) => {
              if (event.metaKey || event.ctrlKey || event.shiftKey) return
              event.preventDefault()
              go(choice.next)
            })
          }
          className={choice.on ? 'font-bold text-brand-ink' : undefined}
        >
          {choice.logo && (
            <ServiceLogo
              name={choice.logo.name}
              logo={choice.logo.logo}
              className="size-6"
            />
          )}
          <span className="flex-1">
            <span
              className={cx(
                choice.state === 'exclude' &&
                  'text-fg-2 line-through decoration-2',
              )}
            >
              {choice.label}
            </span>
            {choice.state && (
              <span className="sr-only">{stateWord(choice.state)}</span>
            )}
          </span>
          {choice.on && <Icon name="check" size={16} />}
          {choice.state === 'exclude' && <Icon name="exclude" size={16} />}
        </MenuLink>
      ))}
    </>
  )
}

/** A list group's chip choices, with "Tanto faz" first. */
const listOf = (
  options: GalleryView['options'],
  search: GallerySearch,
  group: 'genres' | 'decades',
) => withAny(search, group, listChoices(options, search, group))

type QuickFiltersProps = {
  options: GalleryView['options']
  search: GallerySearch
  /** Goes to the Galeria of `next` without loading the page again. */
  go?: (next: GallerySearch) => void
  hrefOf?: HrefOf
  /** Onde assistir and Já vi; off in the rating mode. */
  marks?: boolean
  /** On a phone, the filters' screen of a facet (#2717). */
  openFacet: (facet: string) => void
}

export function GalleryQuickFilters({
  options,
  search,
  go,
  hrefOf,
  marks = true,
  openFacet,
}: QuickFiltersProps) {
  const place = { go, hrefOf }
  return (
    <>
      <QuickMenu
        {...place}
        name={GALLERY.genre}
        choices={listOf(options, search, 'genres')}
        single={false}
        onPhone={() => openFacet('genero')}
      />
      <QuickMenu
        {...place}
        name={GALLERY.year}
        choices={listOf(options, search, 'decades')}
        single={false}
      />
      <RatingMenu search={search} {...place} />
      {marks && (
        <QuickMenu
          {...place}
          name={GALLERY.services}
          choices={serviceChoices(options, search)}
          single={false}
          foot={GALLERY.justWatch}
        />
      )}
      {marks && <SeenLink {...seenChip(search)} {...place} />}
    </>
  )
}

/** Já vi as one chip of the row (#3173): each tap goes on to the next of
 * "Já vi", "Não vi" and off, and its words change with it. */
export function SeenLink({
  text,
  on,
  next,
  go,
  hrefOf = galleryHref,
}: Omit<ReturnType<typeof seenChip>, 'next'> & {
  next: GallerySearch
  go?: (next: GallerySearch) => void
  hrefOf?: HrefOf
}) {
  return (
    <ChipLink
      href={hrefOf(next)}
      on={on}
      state={on ? 'include' : 'none'}
      current="true"
      go={go && (() => go(next))}
    >
      {text}
    </ChipLink>
  )
}

/** Nota mínima and its menu. */
const RatingMenu = ({
  search,
  ...place
}: Pick<QuickFiltersProps, 'search' | 'go' | 'hrefOf'>) => (
  <QuickMenu
    {...place}
    name={GALLERY.quickRating}
    choices={ratingChoices(search)}
    single
  />
)

/** Filtros (#3176), read when she first opens it. */
const GalleryPanel = lazy(async () => ({
  default: (await import('./filter-panel')).GalleryPanel,
}))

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
export function Warnings({ warnings }: { warnings: ReadonlyArray<string> }) {
  if (warnings.length === 0) return null
  return (
    <p role="status" className="font-ui text-caption text-fg-2">
      {warnings.join(' ')}
    </p>
  )
}

/** The count and the grid while a change of filters is on its way. */
export function PendingResults({ label }: { label: string }) {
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
      <div className="poster-grid">
        {Array.from({ length: 9 }, (_, i) => (
          <FinderCardSkeleton key={i} />
        ))}
      </div>
    </section>
  )
}

/** The count, read out on the phone and shown from 560px, where it does
 * not take a row of its own over the posters (#2715); under the Nota
 * prevista order, what it ranks. */
export function ResultsHeader({
  gallery,
  search,
}: {
  gallery: GalleryView
  search: GallerySearch
}) {
  return (
    <div className="flex flex-col gap-1">
      {!gallery.streaming && (
        <p
          aria-live="polite"
          className="font-ui text-control-m text-fg tabular-nums max-[559px]:sr-only"
        >
          {GALLERY.count(gallery.total)}
        </p>
      )}
      <SortCaption gallery={gallery} search={search} />
    </div>
  )
}

/** Goes to the Galeria of `next` without loading the page again: `replace`,
 * in place of the address (the search box as she types); `whole`, as she
 * chose it in Filtros, and not with what its kinds had on before (#3176). */
export type GoSearch = (
  next: GallerySearch,
  replace?: boolean,
  whole?: boolean,
) => void

/** What the Galeria offers before its options are here. */
const NO_OPTIONS: GalleryView['options'] = {
  genres: [],
  countries: [],
  languages: [],
  moods: [],
  services: [],
  curatedLists: [],
  awards: [],
  topRated: { size: 0, minVotes: 0 },
  tags: [],
  serviceRow: [],
}

/** The Galeria's Filtros over `search`: `opener` draws the header, whose
 * button opens them. Chegou has them too (#2970), read when she asks, and
 * what she picks there opens the Galeria. */
export function GalleryFilters({
  options = NO_OPTIONS,
  search,
  onSearch,
  rating,
  within,
  opener,
}: {
  options?: GalleryView['options']
  search: GallerySearch
  onSearch: GoSearch
  /** Dar notas, whose it is. */
  rating?: { person: string }
  /** The page the filters narrow (#3817). */
  within?: Within
  opener: (open: (start?: string) => void, band: ReactNode) => ReactNode
}) {
  const { learned, learn } = useLearned(galleryListState(search))
  const visitor = useVisitorSignIn() !== null
  const named = (state: ListState) =>
    listGroups(options, state, learned, LIST_GROUPS, true)
  return (
    <ListFilterControls
      applied={search}
      groups={named}
      opener={opener}
      listOf={galleryListState}
      withList={withListState}
      onApply={onSearch}
      others={(applied) => otherChips(applied, options.topRated.size, true)}
      panel={(opening) => (
        <GalleryPanel
          {...opening}
          search={search}
          options={options}
          visitor={visitor}
          rating={rating?.person}
          within={within}
          named={named}
          onFound={learn}
          onApply={(next) => onSearch(next, false, true)}
        />
      )}
    />
  )
}
