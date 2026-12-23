import { MAIN_GROUPS } from '@filmes/finder/filter-fields'
import { stateWord } from '@filmes/finder/filter-cycle'
import { GALLERY_VOTES } from '@filmes/finder/filter-options'
import { cardLabel } from '@filmes/finder/home'
import { titlePath } from '#/content/paths'
import { TitleSearch } from '@filmes/finder/title-search'
import {
  chipWords,
  chosenOf,
  filtersOn,
  moreOn,
  otherChips,
  shelfChoices,
  ratingChoices,
  seenChoices,
  serviceChoices,
  listChoices,
  sortChoices,
  withAny,
  unfiltered,
  type ExploreChoice,
} from '@filmes/finder/explore-chrome'
import {
  GALLERY_OFFERS,
  GALLERY_YEARS,
  galleryListState,
  gallerySearch,
  offerField,
  offersOf,
  type GalleryOffer,
  type GallerySearch,
  galleryHref,
  withListState,
  GALLERY_AGE_RATINGS,
  rateModeHref,
  searchOnly,
  LIST_GROUPS,
  type ListState,
  newSessionLike,
  type NominationSession,
} from '#/content/gallery-search'
import { useSorts, useVisitorSignIn } from './visitor-sign-in'
import { VisitorActions } from './open-page'
import { Segmented } from './ds/segmented'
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
} from 'react'
import type { GalleryView, GalleryFilm } from '#/platform/people'
import { cx } from './ds/cx'
import { Icon } from './ds/icons'
import { Menu, MenuLink } from './ds/popover'
import { ListFilterControls, useLearned, TriToggle } from './list-filters'
import { SeenAndRating } from './seen-and-rating'
import { ServiceLogo } from './explore-tabs'
import {
  ExploreHeader,
  FiltersButton,
  HighlightChips,
  KindChips,
  ModeLink,
  ShelfChips,
  ChipLink,
} from './explore-header'
import { EXPLORE_WORDS } from '@filmes/finder/explore-words'
import { readGalleryCount } from '#/content/gallery'
import { buttonClass, MENU_LABEL } from './ds/button-class'
import { Select, TextField } from './ds/field'
import { useHydrated } from './post-form'
import { weekdayDate } from './dates'
import { CARD_LINK, FinderCard, FinderCardSkeleton } from './ds/finder-card'
import { CardMenu } from './ds/card-menu'
import { takeSheet } from './came-from'
import { CATALOG_SEARCH } from './film-search'
import { EmptyState } from './ds/notice'
import { LoadMore, VirtualGrid, type GridColumns } from './ds/virtual-grid'
import { SkeletonText } from './ds/skeleton'
import type { MorePages } from './feed'

// The filter sheet's year shortcuts and offer types (#1177, map #1173). "Este ano" and "Ano passado" are one choice
// of three, the year counted by the engine's Today. With a service on, "O que conta no serviço" says which offers
// count: assinatura and grátis ou com anúncios as before (#559), aluguel and compra when she asks, over the sheet's
// draft (`set`); the address drops an `oferta` with no service. "Lançamento" shows above the years (#1235): alone,
// "Este ano" read as "watched this year".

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

function Offers({
  search,
  set,
}: {
  search: GallerySearch
  set: (next: GallerySearch) => void
}) {
  const on = offersOf(search)
  return (
    <fieldset className="m-0 min-w-0 border-0 p-0 font-ui text-fg">
      <legend className="mb-1.5 p-0 text-control-s">{GALLERY.offers}</legend>
      <div className="flex flex-wrap gap-x-4 gap-y-2">
        {GALLERY_OFFERS.map((offer) => (
          <TriChip
            key={offer}
            label={GALLERY.offerNames[offer]}
            state={on.includes(offer) ? 'include' : 'none'}
            onCycle={() =>
              set(
                gallerySearch({
                  ...search,
                  oferta: offerField(toggled(on, offer)),
                }),
              )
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
  /** Writes the sheet's draft. */
  set: (next: GallerySearch) => void
  /** The page has the streaming services: the rating mode has none. */
  services?: boolean
}) {
  return (
    <>
      <Segmented
        label={GALLERY.year}
        showLabel
        options={YEAR_OPTIONS}
        onReselect={() => set(gallerySearch({ ...search, ano: undefined }))}
        value={search.ano ?? ''}
        onChange={(value) =>
          set(gallerySearch({ ...search, ano: value || undefined }))
        }
      />
      {/* Why it is beside the Década, and not one of its chips (#1556). */}
      <p className="-mt-2 text-caption text-fg-2">{GALLERY.yearHint}</p>
      {services && serviceOn(search) && <Offers search={search} set={set} />}
    </>
  )
}

// Explorar's five most used filters (#1478): Gênero, Década, Nota mínima, Onde assistir, each a chip that opens a
// small menu under it (`Menu`, shadcn's DropdownMenu, #2745), and Já vi, the toggle triplo right in the row (#1543:
// Tanto faz · Já vi · Não vi, one tap, no menu). Every choice is a link to the Galeria with it (a list value one step
// along the cycle, #2941, a minimum, a mark); a tap (`go`) stays on the page and closes the menu. A chip with its filter on is on the
// velvet's tint and says what is on. The rating mode (#1508) has the same chips, its links to its own page (`hrefOf`),
// without Onde assistir and Já vi (`marks`): it shows only the films not seen, and the services would ask TMDB of
// each one.

/** The address of a choice: the Galeria's, or the rating mode's. */
type HrefOf = (next: GallerySearch) => string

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
  shortWords?: string
  hrefOf?: (next: S) => string
  /** From 560px, the menu opens to the chip's left: the chip ends the
   * line (Ordenar, #1594). */
  end?: boolean
  /** A narrower chip that gives way to its row, its words cut short
   * rather than wrapping the row (the Grade de sementes's, #1646). */
  dense?: boolean
  /** Under 900px the chip is a button that opens this in place of the
   * menu: Gênero's full screen (spec #2709 D7, #2717). */
  onPhone?: () => void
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
  onPhone,
}: QuickMenuProps<S>) {
  const on = chosenOf(choices, single)
  if (choices.length === 0) return null
  const size = dense ? 'seat-dense' : 'seat'
  const text = shortWords ?? words ?? chipWords(name, on, single)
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
        label={shortWords ? words : undefined}
        title={name}
        align={end ? 'end' : 'start'}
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
            <span className="max-w-[24ch] truncate">{text}</span>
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
      <span className="max-w-[24ch] truncate">{text}</span>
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

function GalleryQuickFilters({
  options,
  search,
  go,
  hrefOf,
  marks = true,
  openFacet,
  everyFacet = false,
}: {
  options: GalleryView['options']
  search: GallerySearch
  /** Goes to the Galeria of `next` without loading the page again. */
  go?: (next: GallerySearch) => void
  hrefOf?: HrefOf
  /** Onde assistir and Já vi; off in the rating mode. */
  marks?: boolean
  /** On a phone, the filters' screen of a facet (#2717). */
  openFacet: (facet: string) => void
  /** Every list chip opens its screen there, not Gênero's alone: Filtros'
   * Rápidos (#2969). */
  everyFacet?: boolean
}) {
  const screenOf = (facet: string) =>
    everyFacet ? () => openFacet(facet) : undefined
  return (
    <>
      <QuickMenu
        name={GALLERY.genre}
        choices={listOf(options, search, 'genres')}
        single={false}
        go={go}
        hrefOf={hrefOf}
        onPhone={() => openFacet('genres')}
      />
      <QuickMenu
        name={GALLERY.decade}
        choices={listOf(options, search, 'decades')}
        single={false}
        go={go}
        hrefOf={hrefOf}
        onPhone={screenOf('decades')}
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
          onPhone={screenOf('services')}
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
  // A visitor has no Nota prevista (#2061).
  const sorts = useSorts()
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
      choices={sortChoices(search, sorts)}
    />
  )
}

// The Galeria's filters (#989, map #985): the band over the grid, with "Filtros" and what is on, and the design
// system's sheet, where every list filter takes several values, each included or excluded, the count of what they
// leave on its button. The sheet holds the Galeria's other filters too (the order, the IMDb minimums, Já vi?, Na
// minha lista, Os 250 de maior nota). Applying goes to the Galeria of the new query (`onSearch`), back on the first
// page.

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
  readonly topRated: number
}

const AGE_RATING_OPTIONS = [
  { value: '', label: GALLERY.any },
  ...GALLERY_AGE_RATINGS.map((rating) => ({
    value: String(rating),
    label: GALLERY.ageRatingOf(rating),
  })),
]

/** A select over the draft. */
const selectProps = (
  search: GallerySearch,
  name: 'votos' | 'classificacao',
  change: (patch: Record<string, unknown>) => void,
) => ({
  clearOnReselect: true,
  value: search[name] === undefined ? '' : String(search[name]),
  onChange: (event: { target: { value: string } }) =>
    change({ [name]: event.target.value }),
})

/** The sheet's controls that are not a list, over the draft: the order,
 * the Nota mínima and Já vi are chips of the row (#1478). */
function Extras({
  search,
  set,
  marks,
}: {
  search: GallerySearch
  set: (next: GallerySearch) => void
  marks: Marks
}) {
  const change = (patch: Record<string, unknown>) =>
    set(gallerySearch({ ...search, ...patch }))
  const toggle = (name: 'lista' | 'maior_nota', label: string) => (
    <TriChip
      label={label}
      state={search[name] === 'sim' ? 'include' : 'none'}
      onCycle={() =>
        change({ [name]: search[name] === 'sim' ? undefined : 'sim' })
      }
    />
  )
  return (
    <>
      <Select
        label={GALLERY.votes}
        options={choices(GALLERY_VOTES, GALLERY.votesOf, search.votos)}
        {...selectProps(search, 'votos', change)}
      />
      <SeenAndRating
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
            {...selectProps(search, 'classificacao', change)}
          />
        }
      />
      <div className="flex flex-wrap gap-2">
        {marks.marks && toggle('lista', GALLERY.watchlist)}
        {toggle('maior_nota', GALLERY.topRated(marks.topRated))}
      </div>
    </>
  )
}

/** Explorar's sheet, centered. */
const EXPLORE_SHEET = {
  title: EXPLORE_WORDS.filters,
  size: 'center',
} as const

const isMain = (group: string) => MAIN_GROUPS.some((main) => main === group)

function useGalleryFilters(
  options: GalleryView['options'],
  search: GallerySearch,
  person?: string,
) {
  const { learned, learn } = useLearned(galleryListState(search))
  // A visitor (#2061): no Já vi, Na minha lista nor Onde assistir.
  const visitor = useVisitorSignIn() !== null
  const marks = !visitor
  const only = marks ? LIST_GROUPS : LIST_GROUPS.filter((g) => g !== 'services')
  const groupsOf = (state: ListState) =>
    listGroups(options, state, learned, only).map((group) => ({
      ...group,
      main: isMain(group.id),
      ...(group.id === 'services' && { hint: GALLERY.servicesHint }),
    }))
  const flags = { marks, topRated: options.topRated.size }
  const count = useCallback(
    (draft: GallerySearch) =>
      readGalleryCount({
        data: { search: draft, ...(person && { pessoa: person }) },
      }),
    [person],
  )
  return { flags, groupsOf, learn, count }
}

// The Galeria's Indicação (#567): in a poster's ⋯ menu, one row per open Session where she is a Presente, which
// nominates the film for it (#506); with no open Session, "Nova Sessão com este", the form with the Parecido filled
// (#473).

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
      <AppLink href={newSessionLike(film.id)} className={MENU_ACTION}>
        {GALLERY.newSessionLike}
      </AppLink>
    )
  if (!onNominate) return null
  return (
    <div
      role="group"
      aria-labelledby={`indicar-${film.id}`}
      className="flex flex-col gap-2"
    >
      <p id={`indicar-${film.id}`} className={MENU_LABEL}>
        {GALLERY.nominate}
      </p>
      {sessions.map((session) => (
        <Button
          key={session.id}
          type="button"
          onClick={() => onNominate(session.id)}
          variant="secondary"
          className="min-h-12"
        >
          {GALLERY.nominateTo(weekdayDate(session.date), session.others)}
        </Button>
      ))}
    </div>
  )
}

// A poster of the Galeria (#556, #562, redrawn in #992): the one title
// card (`FinderCard`, #2718) that opens the film's page (`/filme/<id>`),
// with the "Já vi" seal and her Nota, and Início's ⋯ menu over its corner
// (`CardMenu`) in place of the row of icons it had under it. The menu
// holds "Já vi", which opens the 1–10 strip (`Sheet`, at the foot of the
// screen), "Desfazer" for what she has just said, "Quero ver" (#566) and
// the Indicação (#567, `NominateRows`). With the JavaScript, a tap on the
// poster opens the film's sheet over the grid (#990, `FilmSheetHost`).

/** A poster's width on the Galeria's grid (2 columns, 4 from 560px, 5
 * from 1040px), for its `srcset`; the rating mode's grid is the same. */
export const GALLERY_SIZES =
  '(min-width: 1040px) 160px, (min-width: 560px) 22vw, 46vw'

/** The address of a title's page (#2713): a mixed grid holds both kinds. */
const pathOf = (film: { id: string; kind?: 'film' | 'show' }) =>
  titlePath(film.id, film.kind ?? 'film')

type Mark = number | 'seen' | null

/** A row of the card's ⋯ menu: the sheet's buttons, as on Início. */
const MENU_ACTION = buttonClass({ variant: 'secondary', className: 'min-h-12' })

/** A film only an imported list has (#566): the menu says the service to
 * remove it at. */
function ImportedList({ list }: { list: string | null }) {
  if (list === null || list === 'filmes') return null
  return (
    <p className="flex flex-col py-1">
      <span className="text-control-m text-fg">{GALLERY.onImported(list)}</span>
      <span className="text-caption text-fg-2">{GALLERY.removeAt(list)}</span>
    </p>
  )
}

/** "Quero ver" (#566): a toggle for her Lista do Finder, pressed while on
 * it. A film only an imported list has gets none: the menu says where to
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
  if (!onList || (list !== null && !on) || (rated && !on)) return null
  return (
    <Button
      type="button"
      aria-pressed={on}
      onClick={onList}
      variant="choice"
      className="min-h-12"
    >
      {on && <Icon name="check" size={18} />}
      {GALLERY.wantToWatch}
    </Button>
  )
}

type PosterState = GalleryPosterProps & { mark: Mark; open: boolean }

/** Já vi, which opens the 1–10 strip at the foot of the screen, or
 * Desfazer while there is something to take back. Either closes the
 * menu. */
function SeenAction({
  film,
  mark,
  close,
}: Pick<PosterState, 'film' | 'mark'> & { close: () => void }) {
  const { seen, live } = useContext(PosterActions)!
  if (seen.undoOf(film).length > 0)
    return (
      <Button
        type="button"
        onClick={() => {
          close()
          void seen.undo(film)
        }}
        variant="secondary"
        className="min-h-12"
      >
        {GALLERY.undo}
      </Button>
    )
  if (!live.seen) return null
  return (
    <Button
      type="button"
      aria-label={GALLERY.seenButton(film.title, mark)}
      onClick={() => {
        close()
        seen.setOpen(film)
      }}
      variant="secondary"
      className="min-h-12"
    >
      {GALLERY.seenAction}
    </Button>
  )
}

/** The card's ⋯ menu (#2718), the same as Início's: Ver detalhes, then
 * Já vi, Quero ver and the Indicação (#567); a visitor's rows go to
 * Entrar. */
function PosterMenu({ film, mark }: PosterState) {
  const { lists, live, sessions, nominations } = useContext(PosterActions)!
  const visitor = useVisitorSignIn() !== null
  const list = lists.listOf(film)
  return (
    <CardMenu film={{ ...film, seen: mark }} row="explorar" href={pathOf(film)}>
      {(close) =>
        visitor ? (
          <VisitorActions title={film.title} className={MENU_ACTION} />
        ) : (
          <>
            <SeenAction film={film} mark={mark} close={close} />
            <WantToWatch
              list={list}
              rated={typeof mark === 'number'}
              onList={live.list ? () => void lists.toggle(film) : undefined}
            />
            <ImportedList list={list} />
            {sessions && (
              <NominateRows
                film={film}
                sessions={sessions}
                onNominate={
                  live.nominate
                    ? (session) => {
                        close()
                        void nominations.nominate(film, session)
                      }
                    : undefined
                }
              />
            )}
          </>
        )
      }
    </CardMenu>
  )
}

type GalleryPosterProps = {
  film: GalleryFilm
  n: number
  anchor?: string
  date?: string
  originalTitle?: string | null
}

export function GalleryPoster(props: GalleryPosterProps) {
  const { seen } = useContext(PosterActions)!
  const state = {
    ...props,
    mark: seen.markOf(props.film),
    open: seen.open?.id === props.film.id,
  }
  return (
    <div id={props.anchor} className="relative min-w-0 font-ui text-fg">
      <GalleryPosterLink {...state} />
      <PosterMenu {...state} />
    </div>
  )
}

function GalleryPosterLink({
  date,
  originalTitle,
  film,
  n,
  mark,
  open,
}: PosterState) {
  const card = { ...film, seen: mark }
  const onOpen = useFilmLinkClick(film.id)
  return (
    <AppLink
      href={pathOf(film)}
      onClick={onOpen}
      data-card-title={film.title}
      aria-label={[cardLabel(card), originalTitle, date]
        .filter(Boolean)
        .join(', ')}
      className={CARD_LINK}
    >
      <FinderCard
        film={card}
        priority={n === 1}
        sizes={GALLERY_SIZES}
        open={open}
        release={date ? { date, originalTitle } : undefined}
      />
    </AppLink>
  )
}

// The strip opens only on a tap, so Explorar's chunk leaves it out (#1803).
const RatingStrip = lazy(async () => ({
  default: (await import('./rating-strip')).RatingStrip,
}))

/** The foot of the screen where an open strip or a refusal sits: the
 * raised tone, the sheet's rounded top, over the safe area. */
export const FOOT =
  'sticky bottom-0 z-10 -mx-gutter flex flex-col gap-3 rounded-t-lg border-x border-t border-line bg-raised px-gutter pt-3 pb-bar-safe font-ui text-fg min-[900px]:mx-0'

// Each editorial shelf toggles its own filter and keeps the others, search and order.
// On the phone the row scrolls sideways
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

// Explorar's search box (#1478): the title search over the grid. It adds to the filters on, and filters the grid as
// she types, a beat after the last key, in place (`go`, which replaces the address, so Back leaves Explorar instead
// of walking each letter). The rating mode (#1508) keeps it on its own page.

/** How long the grid waits after the last key. */
const TYPE_DELAY = 300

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

export function GalleryTitleSearch({
  field,
}: {
  field: ReturnType<typeof useTitleSearch>
}) {
  const { text, type, send, clear } = field
  return (
    <form
      role="search"
      className="flex min-w-0 flex-1 items-end gap-1"
      onSubmit={(event) => {
        event.preventDefault()
        send(text)
      }}
    >
      <div className="min-w-0 flex-1">
        <TitleSearch value={text} change={type} submit={send}>
          {(field) => (
            <TextField
              type="search"
              name="q"
              icon="search"
              label={field.label}
              hideLabel
              placeholder={field.placeholder}
              autoComplete="off"
              enterKeyHint="search"
              value={field.value}
              onChange={(event) => field.change(event.target.value)}
              onKeyDown={(event) => {
                // Enter searches at once, without waiting for the pause.
                if (event.key !== 'Enter') return
                event.preventDefault()
                field.search(event.currentTarget.value)
              }}
            />
          )}
        </TitleSearch>
      </div>
      {text !== '' && (
        <IconButton icon="close" label={GALLERY.clearSearch} onClick={clear} />
      )}
    </form>
  )
}

export function useTitleSearch(
  search: GallerySearch,
  go: (next: GallerySearch) => void,
) {
  const [text, setText] = useBoxText(search.q ?? '')
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  const send = (value: string) => {
    clearTimeout(timer.current)
    const { q: _q, ...rest } = search
    const q = value.trim()
    go(q === '' ? rest : { ...rest, q })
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

/** The words of the page's kind: films, Séries de TV (#531), or titles
 * under Todos and Anime, which mix both (#2713). */
const wordsOf = (search: GallerySearch) =>
  search.tipo === 'serie'
    ? {
        list: GALLERY.shows,
        more: GALLERY.moreShows,
        empty: GALLERY.showsEmpty,
        emptyHint: GALLERY.showsEmptyHint,
      }
    : search.tipo === 'filme'
      ? {
          list: GALLERY.films,
          more: GALLERY.more,
          empty: GALLERY.empty,
          emptyHint: GALLERY.emptyHint,
        }
      : {
          list: search.tipo === 'anime' ? GALLERY.anime : GALLERY.titles,
          more: GALLERY.moreTitles,
          empty: GALLERY.titlesEmpty,
          emptyHint: GALLERY.emptyHint,
        }

/** The filter sheet's count of the page's kind: none for films. */
const nounOf = (search: GallerySearch) =>
  search.tipo === 'serie'
    ? { one: 'série', many: 'séries', none: 'Nenhuma série' }
    : search.tipo === 'filme'
      ? undefined
      : { one: 'título', many: 'títulos', none: 'Nenhum título' }

/** The query with only its kind: the plain Galeria of that kind. */
const kindOnly = (search: GallerySearch): Pick<GallerySearch, 'tipo'> =>
  search.tipo === undefined ? {} : { tipo: search.tipo }

/** The anchor of the `n`th poster, from 1: the focus after "Mais filmes". */
const posterAnchor = (n: number) => `filme-${n}`

/** The grid's columns, as its classes lay them out. */
const COLUMNS: GridColumns = [
  { from: 0, count: 2 },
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

const PosterActions = createContext<
  | (ReturnType<typeof usePosterActions> &
      Pick<GalleryScreenProps, 'sessions'> & { openFilm: (id: string) => void })
  | null
>(null)

function Grid({ films, label, focusOn, onEnd }: GridProps) {
  useFocusPoster(films, focusOn)
  return (
    <VirtualGrid
      items={films}
      keyOf={(film) => film.id}
      columns={COLUMNS}
      estimateRow={POSTER_ROW}
      onEnd={onEnd}
      label={label}
      className="relative grid grid-cols-2 gap-x-3 gap-y-5 min-[560px]:grid-cols-4 min-[1040px]:grid-cols-5"
      renderItem={(film, i) => (
        <GalleryPoster film={film} n={i + 1} anchor={posterAnchor(i + 1)} />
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
export function Warnings({ warnings }: { warnings: ReadonlyArray<string> }) {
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
    <nav
      aria-label={GALLERY.people}
      className="-mx-gutter overflow-x-auto px-gutter"
    >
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

function Unavailable({ onRetry }: { onRetry?: () => void }) {
  return (
    <Page>
      <EmptyState icon="alert" title={GALLERY.unavailable}>
        {GALLERY.unavailableHint}
      </EmptyState>
      {onRetry && (
        <Button variant="secondary" className="self-center" onClick={onRetry}>
          {GALLERY.retry}
        </Button>
      )}
    </Page>
  )
}

/** A list that has taken long to come (#2710): it says so, and Tentar de
 * novo reads it again. */
export function SlowRead({ onRetry }: { onRetry?: () => void }) {
  return (
    <div className="flex flex-wrap items-center gap-3 font-ui">
      <p role="status" className="text-body-m text-fg-2">
        {GALLERY.slow}
      </p>
      {onRetry && (
        <Button variant="secondary" onClick={onRetry}>
          {GALLERY.retry}
        </Button>
      )}
    </div>
  )
}

/** The screen's column, on the design system's canvas. */
function Page({ children }: { children: ReactNode }) {
  return (
    <div className="bg-canvas font-ui text-fg">
      <main className="mx-auto flex w-full max-w-page flex-col gap-group px-gutter pt-2 min-[560px]:gap-4 min-[900px]:max-w-wide min-[900px]:pt-6">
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

const posterStatus = (
  seen: SeenMarks,
  lists: WatchlistMarks,
  nominations: Nominations,
) =>
  (seen.refused && GALLERY.seenRefusals[seen.refused]) ??
  (lists.refused && GALLERY.listRefusals[lists.refused]) ??
  nominations.reply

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
  const status = posterStatus(seen, lists, nominations)
  const film = seen.open
  if (film === null && status === null) return null
  return (
    <div data-action-bar="" className={FOOT}>
      {status !== null && (
        <p role="status" className="text-body-m font-semibold">
          {status}
        </p>
      )}
      {film !== null && (
        <Suspense>
          <RatingStrip
            key={film.id}
            title={film.title}
            value={seen.markOf(film) ?? undefined}
            onRate={(said) => void seen.say(film, said)}
            onClose={() => seen.setOpen(null)}
          />
        </Suspense>
      )}
    </div>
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
      <div className="grid grid-cols-2 gap-x-3 gap-y-5 min-[560px]:grid-cols-4 min-[1040px]:grid-cols-5">
        {Array.from({ length: 9 }, (_, i) => (
          <FinderCardSkeleton key={i} />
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
}

function Results({ gallery, search, go, more }: ResultsProps) {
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
      <ResultsHeader gallery={gallery} search={search} />
      <Warnings warnings={gallery.warnings ?? []} />
      {gallery.films.length === 0 ? (
        <Empty search={search} stopped={stopped} go={go} />
      ) : (
        <Grid
          films={gallery.films}
          label={words.list}
          focusOn={focusOn}
          onEnd={auto}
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

/** The count, read out on the phone and shown from 560px, where it does
 * not take a row of its own over the posters (#2715); under the Nota
 * prevista order, what it ranks. */
export function ResultsHeader({
  gallery,
  search,
}: Pick<ResultsProps, 'gallery' | 'search'>) {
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

type CatalogFiltersProps = {
  children?: ReactNode
  rating?: {
    person: string
    keep: Record<string, string>
    hrefOf: HrefOf
    lead: LeadShelf
    /** Explorar's address of the query, when she rates for herself: the
     * search row's way back (#1803). */
    explore?: string
  }
  gallery: GalleryView
  search: GallerySearch
  onSearch: ((next: GallerySearch, replace?: boolean) => void) | undefined
  arrivals: boolean
}

/** Explorar's header (#2715), Dar notas' too: the search with Filtros and
 * the mode's link, then one row of chips (`ExploreHeader`): the kind, the
 * Destaques, the quick filters, Ordenar and what is on. In Dar notas the
 * Sagas shelf leads the Destaques, and with it open the row has only
 * them. */
export function CatalogFilters({
  rating,
  gallery,
  search,
  onSearch,
  arrivals,
  children,
}: CatalogFiltersProps) {
  const apply = onSearch ?? (() => undefined)
  const field = useTitleSearch(search, (next) => apply(next, true))
  const { options } = gallery
  const { flags, groupsOf, learn, count } = useGalleryFilters(
    options,
    search,
    rating?.person,
  )
  const sagas = rating?.lead.current === true
  return (
    <>
      <ListFilterControls
        applied={search}
        groups={groupsOf}
        inline
        opener={(open, _on, band) => (
          <ExploreHeader
            search={
              <>
                {!sagas && <GalleryTitleSearch field={field} />}
                {!sagas && (
                  <FiltersButton on={filtersOn(search)} onOpen={() => open()} />
                )}
                <ModeOf search={search} rating={rating} />
              </>
            }
            row={catalogRow({
              search,
              onSearch,
              rating,
              arrivals,
              options,
              marks: flags.marks,
              band,
              openFacet: open,
            })}
          />
        )}
        sheet={EXPLORE_SHEET}
        pages
        listOf={galleryListState}
        withList={withListState}
        count={count}
        onApply={apply}
        onFound={learn}
        noun={nounOf(search)}
        on={filtersOn}
        others={(applied) =>
          otherChips(applied, options.topRated.size, !rating)
        }
        more={moreOn}
        // Dar notas lists what she has not seen, whatever she clears.
        clear={(draft) => ({
          ...unfiltered(draft),
          ...(rating && draft.visto && { visto: draft.visto }),
        })}
        quick={(draft, set, openFacet) => (
          <GalleryQuickFilters
            options={options}
            search={draft}
            go={set}
            hrefOf={rating?.hrefOf}
            marks={flags.marks}
            openFacet={openFacet}
            everyFacet
          />
        )}
        extra={(draft, set) => (
          <>
            <Extras search={draft} set={set} marks={flags} />
            <GalleryOfferFilters
              search={draft}
              set={set}
              services={flags.marks}
            />
          </>
        )}
      />
      {children}
    </>
  )
}

/** The mode's link in the search row: Dar notas from Explorar, and back
 * when she rates for herself; a visitor has none (#2061). */
function ModeOf({
  search,
  rating,
}: Pick<CatalogFiltersProps, 'search' | 'rating'>) {
  const visitor = useVisitorSignIn() !== null
  const mode = rating
    ? rating.explore !== undefined && (
        <ModeLink to="explore" href={rating.explore} />
      )
    : !visitor && <ModeLink to="rate" href={rateModeHref(search)} />
  return mode && <div className="ml-auto flex">{mode}</div>
}

/** The chip row's parts (`EXPLORE_ROW`): with the Sagas shelf open, the
 * Destaques alone. */
function catalogRow({
  search,
  onSearch,
  rating,
  arrivals,
  options,
  marks,
  band,
  openFacet,
}: Pick<CatalogFiltersProps, 'search' | 'onSearch' | 'rating' | 'arrivals'> & {
  options: GalleryView['options']
  marks: boolean
  band: ReactNode
  openFacet: (facet: string) => void
}) {
  const sagas = rating?.lead.current === true
  const hrefOf = rating?.hrefOf ?? galleryHref
  const lead = rating?.lead
  return {
    kinds: !sagas && (
      <KindChips search={search} hrefOf={hrefOf} go={onSearch} />
    ),
    // A title search has no Destaques on the web, as before.
    highlights: !search.q && (
      <HighlightChips lists={!rating} arrivals={arrivals}>
        {lead && (
          <ChipLink href={lead.href} on={lead.current} go={lead.go}>
            {lead.label}
          </ChipLink>
        )}
        <ShelfChips
          choices={shelfChoices(search, options.topRated.size).map(
            (choice) => ({ ...choice, on: !sagas && choice.on }),
          )}
          hrefOf={hrefOf}
          go={onSearch}
        />
      </HighlightChips>
    ),
    quick: !sagas && (
      <GalleryQuickFilters
        options={options}
        search={search}
        go={onSearch}
        hrefOf={rating?.hrefOf}
        marks={marks}
        openFacet={openFacet}
      />
    ),
    sort: !sagas && (
      <GallerySortMenu search={search} go={onSearch} hrefOf={rating?.hrefOf} />
    ),
    active: !sagas && band,
  }
}

type GalleryScreenProps = {
  sheet?: { film?: string; onOpen: (id: string) => void; onClose: () => void }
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
  /** The list on its way has taken long (#2710): the grid says so. */
  slow?: boolean
  /** Reads the list again: Tentar de novo while it is slow, or once it
   * failed (`gallery` null). */
  onRetry?: () => void
}

export function GalleryScreen({
  sheet,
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
  slow = false,
  onRetry,
}: GalleryScreenProps) {
  if (gallery === null) return <Unavailable onRetry={onRetry} />
  // The sheet's kind is the title's own: a page under Todos or Anime
  // holds both (#2713).
  const kindOf = (id: string) =>
    gallery.films.find((item) => item.id === id)?.kind ??
    (search.tipo === 'serie' ? 'show' : 'film')
  return (
    <FilmSheetHost
      sheet={sheet}
      sendSeen={sendSeen}
      sendWatchlist={sendWatchlist}
      sendNominate={sendNominate}
      sessions={sessions}
      kind={kindOf}
    >
      <CatalogFilters
        gallery={gallery}
        search={search}
        onSearch={onSearch}
        arrivals={arrivals}
      >
        <div className="flex flex-col gap-3 min-[560px]:gap-4">
          {pending ? (
            <>
              {slow && <SlowRead onRetry={onRetry} />}
              <PendingResults label={wordsOf(search).list} />
            </>
          ) : (
            <Results
              gallery={gallery}
              search={search}
              go={onSearch}
              more={more}
            />
          )}
        </div>
      </CatalogFilters>
    </FilmSheetHost>
  )
}

const GalleryFilmSheet = lazy(async () => ({
  default: (await import('./film-view')).GalleryFilmSheet,
}))

/** The `onClick` of a link to a film's page (#990): where a sheet is set
 * up, a plain click opens it in place of the page; a click that asks for
 * a new tab or window (a modifier key, the middle button) is the link's. */
function useFilmLinkClick(id: string) {
  const { openFilm } = useContext(PosterActions)!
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
    openFilm(id)
  }
}

/** The film sheet for the links under it (`useFilmLinkClick`), of the
 * `kind` the screen lists, or of each title's own when the screen mixes
 * them (#2713). */
export function FilmSheetHost({
  sendSeen,
  sendWatchlist,
  sendNominate,
  sessions,
  sheet,
  kind,
  children,
}: Pick<
  GalleryScreenProps,
  'sendSeen' | 'sendWatchlist' | 'sendNominate' | 'sessions' | 'sheet'
> & {
  kind?: 'film' | 'show' | ((id: string) => 'film' | 'show')
  children: ReactNode
}) {
  const actions = usePosterActions(sendSeen, sendWatchlist, sendNominate)
  const [local, setFilm] = useState<string | null>(null)
  const controlled = sheet !== undefined
  const film = controlled ? (sheet.film ?? null) : local
  // Back from a name in the sheet (#1534) opens it again on the film.
  // Search already restores the sheet from history. Consume the saved
  // copy without reopening it when Back clears the search entry.
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const kept = takeSheet(sheet?.film)
      // Search uses history even for the closed sheet. After a cancelled
      // name link, consume its saved film without reopening it on Back.
      if (kept && !controlled) setFilm(kept.film)
    })
    return () => cancelAnimationFrame(frame)
  }, [controlled, sheet?.film])
  return (
    <PosterActions.Provider
      value={{ ...actions, sessions, openFilm: sheet?.onOpen ?? setFilm }}
    >
      <Page>
        {children}
        <Sheet {...actions} />
      </Page>
      {film !== null && (
        <Suspense fallback={null}>
          <GalleryFilmSheet
            key={film}
            id={film}
            kind={typeof kind === 'function' ? kind(film) : kind}
            onClose={sheet?.onClose ?? (() => setFilm(null))}
          />
        </Suspense>
      )}
    </PosterActions.Provider>
  )
}
