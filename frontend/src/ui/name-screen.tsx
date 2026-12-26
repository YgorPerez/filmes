import {
  type ReactNode,
  type RefObject,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { useQuery } from '@tanstack/react-query'
import type {
  NameBiography,
  NamePage,
  NamePerson,
  NamePageViewer,
  NameFilm,
} from '@filmes/engine'
import { SORT_LABELS } from '@filmes/finder/filter-options'
import type { ExploreChoice } from '@filmes/finder/explore-chrome'
import { type SeenMark, cardLabel } from '@filmes/finder/title-card'
import { CHOICE_PATH } from '#/content/person-action'
import { titlePath } from '#/content/paths'
import { kindsHeld } from '@filmes/engine/title-word'
import { NONE_OF_KINDS } from '@filmes/finder/kind-choices'
import type { NameSearch } from '#/content/name-search'
import {
  inOrder,
  nameHref,
  nameTitles,
  rolesOn,
  toggleRole,
  withKinds,
} from '#/content/name-grid'
import { EmptyState } from './ds/notice'
import { NAME_PAGE } from './name-words'
import { useTitleBack } from './title-back'
import { PageHeader } from './ds/page-header'
import { AppLink, Button } from './ds/button'
import { buttonClass, PAGE_ACTION } from './ds/button-class'
import { CARD_LINK, FinderCard } from './ds/finder-card'
import { VirtualGrid } from './ds/virtual-grid'
import { DisplayButton, ShelfChips } from './explore-header'
import { KindRow } from './kind-row'
import { usePosterGrid, usePosterImage } from './poster-grid'
import { initialsOf } from './social-queries'

// The name page (#474), `/nome/<id>`: a director's, writer's or actor's titles in one grid of posters, each once (#3179),
// with the year, the Nota do IMDb and the Dono's Nota or Já visto, and a link to its page. With more than one role, the
// kinds it has titles of (#3189) and the
// roles are filters over the grid: a tap turns one on or off, and the ones on add up. From 7 titles on, Explorar's button
// orders them (the newest first, or the most voted) and sizes the posters. Both stay in the address, so Back from a title
// finds the grid as she left it. The page brings the first posters, and the grid asks for the others as it nears them.
// What she said of the name shows above, and her elo weight on a role of it (#1300) only when it changes the name's films
// for her, saying how (#1598), one short line per elo with "Mudar" on the box's heading (#1654). "O que assistir com <nome>"
// opens the new Sessão with the name in "Com" (#650, #930), the screen's one red button (#992). Since #1536 the name opens
// with her photo from TMDB (her initials without one), her birth and the first lines of her biography, the English one
// marked `lang="en"`; "Ler mais" opens the rest there (#3837). Anyone opens it (#1633), as the film's page (#1175): a
// guest of the Link da Sessão taps a name in a film's sheet and reads the Catálogo's part, with no Dono data, no "O que
// assistir com" and no way back into the app; from a vote's card, the way back is "Voltar à votação" (#1585), and Back
// comes to that card.

type Covers = Readonly<Record<string, string | null>>

/** The posters of some titles, by id. */
type LoadCovers = (titles: readonly string[]) => Promise<Covers>

/** The whole biography, asked on "Ler mais"; null when it did not come. */
type LoadBiography = () => Promise<NameBiography | null>

const noBiography: LoadBiography = async () => null

const noCovers: LoadCovers = async () => ({})

/** The screen's column, on the design system's canvas. */
function Page({ children }: { children: ReactNode }) {
  return (
    <div className="bg-canvas font-ui text-fg">
      <main className="mx-auto flex w-full max-w-page flex-col gap-6 px-gutter pt-2 min-[900px]:max-w-wide min-[900px]:pt-6">
        {children}
      </main>
    </div>
  )
}

/** What the grid takes beside the page. */
type GridProps = {
  /** The posters the page brought, by title id; `loadCovers` reads the
   * others. */
  covers?: Covers
  loadCovers?: LoadCovers
  /** The filters and the order, from the address. */
  search?: NameSearch
  /** Goes to a search in place; none, by the link. */
  onSearch?: (next: NameSearch) => void
}

/** The page, or the block that says the engine failed (`null`). */
export function NameScreen({
  page,
  visitor = false,
  loadBiography = noBiography,
  ...grid
}: GridProps & {
  page: NamePage | null
  loadBiography?: LoadBiography
  /** Nobody is logged in (#1633): the Catálogo's part, with no Sessão to open and no way back into the app. */
  visitor?: boolean
}) {
  return (
    <Page>
      {page === null ? (
        <div role="alert">
          <EmptyState icon="alert" title={NAME_PAGE.unavailableTitle}>
            {NAME_PAGE.unavailable}
          </EmptyState>
        </div>
      ) : (
        <>
          <NameHead
            page={page}
            visitor={visitor}
            loadBiography={loadBiography}
          />
          {page.viewer && (
            <NamePageViewerPart page={page} viewer={page.viewer} />
          )}
          <NameTitles page={page} {...grid} />
        </>
      )}
    </Page>
  )
}

/** The head: the way back, the name and her roles, what TMDB says of her and, for a Dono, "O que assistir com" her. */
function NameHead({
  page,
  visitor,
  loadBiography,
}: {
  page: NamePage
  visitor: boolean
  loadBiography: LoadBiography
}) {
  const roles = page.roles.map((role) => NAME_PAGE.roles[role.role])
  const back = useTitleBack(visitor)
  return (
    <>
      <PageHeader
        title={page.name}
        lead={roles.length > 1 ? roles.join(' · ') : undefined}
        back={back}
      />
      <PersonPart name={page.name} person={page.person}>
        {page.person?.biography && (
          <Biography
            key={page.id}
            id={page.id}
            lines={page.person.biography}
            load={loadBiography}
          />
        )}
      </PersonPart>
      {!visitor && (
        <AppLink
          href={`/sessoes/nova?com=${encodeURIComponent(page.id)}`}
          className={buttonClass({ size: 'lg', className: PAGE_ACTION })}
        >
          {NAME_PAGE.newSession(page.name)}
        </AppLink>
      )}
    </>
  )
}

/** "3 de novembro de 1971", of "1971-11-03". */
const birthday = (date: string) =>
  new Date(`${date}T12:00:00Z`).toLocaleDateString('pt-BR', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  })

type BiographyLines = NonNullable<NamePerson['biography']>

/** The whole biography, read once she opens it. What the page has whole is
 * not read. */
function useWholeBiography(
  id: string,
  lines: BiographyLines,
  load: LoadBiography,
) {
  const [open, setOpen] = useState(false)
  const { data, isError, isFetching, refetch } = useQuery({
    queryKey: ['name-biography', id],
    queryFn: async () => {
      const read = await load()
      if (read === null) throw new Error('The biography was not read')
      return read
    },
    enabled: open && lines.more,
    staleTime: Infinity,
    retry: false,
  })
  const first = { paragraphs: [lines.text], language: lines.language }
  const all = lines.more ? data : first
  const whole = open && all !== undefined
  return {
    whole,
    shown: whole ? all : first,
    reading: isFetching,
    failed: isError && !isFetching,
    toggle: () => (isError ? void refetch() : setOpen(!whole)),
  }
}

/** Whether the screen cuts the text of `ref`, while it is not `whole`. */
function useCut(ref: RefObject<HTMLElement | null>, whole: boolean) {
  const [cut, setCut] = useState(false)
  useEffect(() => {
    const node = ref.current
    if (!node || whole) return
    const observer = new ResizeObserver(() =>
      setCut(node.scrollHeight > node.clientHeight),
    )
    observer.observe(node)
    return () => observer.disconnect()
  }, [ref, whole])
  return cut
}

/** The first lines of the biography. "Ler mais" is there when they leave something out, or the screen cuts them, and
 * opens the whole in their place, read on the tap (#3837). */
function Biography({
  id,
  lines,
  load,
}: {
  id: string
  lines: BiographyLines
  load: LoadBiography
}) {
  const text = useRef<HTMLDivElement>(null)
  const { shown, ...reading } = useWholeBiography(id, lines, load)
  const cut = useCut(text, reading.whole)
  return (
    <>
      <div
        ref={text}
        lang={shown.language}
        className={`max-w-[60ch] text-body-m text-pretty text-fg-2 ${reading.whole ? 'flex flex-col gap-3' : 'line-clamp-5'}`}
      >
        {shown.paragraphs.map((paragraph) => (
          <p key={paragraph}>{paragraph}</p>
        ))}
      </div>
      {(lines.more || cut) && <BiographyToggle {...reading} />}
    </>
  )
}

function BiographyToggle({
  whole,
  reading,
  failed,
  toggle,
}: Omit<ReturnType<typeof useWholeBiography>, 'shown'>) {
  return (
    <>
      {failed && (
        <p role="alert" className="text-body-m text-fg">
          {NAME_PAGE.biographyFailed}
        </p>
      )}
      <Button
        variant="quiet"
        aria-expanded={whole}
        aria-busy={reading}
        className="-ml-2 self-start"
        onClick={toggle}
      >
        {whole ? NAME_PAGE.less : NAME_PAGE.more}
      </Button>
    </>
  )
}

/** The photo, or the initials, beside the birth line and the biography (#1536). Without anything from
 * TMDB, the initials alone. */
function PersonPart({
  name,
  person,
  children,
}: {
  name: string
  person: NamePerson | null
  /** The biography. */
  children: ReactNode
}) {
  const born =
    person !== null &&
    (person.birthday !== null || person.placeOfBirth !== null)
      ? NAME_PAGE.born(
          person.birthday === null ? null : birthday(person.birthday),
          person.placeOfBirth,
        )
      : null
  const face = 'size-24 shrink-0 rounded-full border border-line'
  return (
    <section aria-label={NAME_PAGE.about} className="flex items-start gap-4">
      {person?.photo ? (
        <img
          src={person.photo}
          alt={NAME_PAGE.photo(name)}
          width={96}
          height={96}
          loading="lazy"
          className={`${face} bg-sunken object-cover`}
        />
      ) : (
        <span
          aria-hidden="true"
          data-initials=""
          className={`${face} inline-flex items-center justify-center bg-sunken text-title-m text-fg-2 font-stretch-condensed`}
        >
          {initialsOf(name)}
        </span>
      )}
      {(born !== null || children) && (
        <div className="flex min-w-0 flex-col gap-1">
          {born !== null && <p className="text-body-m text-fg">{born}</p>}
          {children}
        </div>
      )}
    </section>
  )
}

/** Her Declarados on the name, and her elo weight on each of its roles that changes its films for her (#1300, #1598): a role
 * she rated a film of the name in, said with how the weight moves her Nota. A weight on a role she rated nothing in changes
 * nothing here, and is not said. */
function NamePageViewerPart({
  page,
  viewer,
}: {
  page: NamePage
  viewer: NamePageViewer
}) {
  const weights = viewer.links.flatMap(({ role, factor }) => {
    const rated =
      page.roles
        .find((r) => r.role === role)
        ?.films.filter((f) => f.viewer?.rating != null).length ?? 0
    return rated === 0 ? [] : [NAME_PAGE.weightLine(role, rated, factor)]
  })
  if (viewer.statements.length === 0 && weights.length === 0) return null
  return (
    <section
      aria-label={NAME_PAGE.you}
      className="flex flex-col gap-1 rounded-md border border-line bg-raised px-4 py-2.5"
    >
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-overline text-fg-2 uppercase">{NAME_PAGE.you}</h2>
        {weights.length > 0 && (
          <AppLink
            href={CHOICE_PATH}
            aria-label={NAME_PAGE.changeLinksLabel}
            className="text-body-m text-brand-ink underline underline-offset-2"
          >
            {NAME_PAGE.changeLinks}
          </AppLink>
        )}
      </div>
      {viewer.statements.length > 0 && (
        <ul aria-label={NAME_PAGE.you} className="flex flex-col gap-1">
          {viewer.statements.map((s) => (
            <li key={`${s.date} ${s.text}`} className="text-body-m">
              {NAME_PAGE.statement(s.text)}
            </li>
          ))}
        </ul>
      )}
      {weights.map((line) => (
        <p key={line} className="text-body-m text-fg-2">
          {line}
        </p>
      ))}
    </section>
  )
}

/** The roles as filters over the grid; none when the name has only one. */
const roleChoices = (
  page: NamePage,
  search: NameSearch,
): ExploreChoice<NameSearch>[] => {
  if (page.roles.length < 2) return []
  const on = new Set(rolesOn(search))
  return page.roles.map(({ role }) => ({
    key: role,
    label: NAME_PAGE.roles[role],
    on: on.has(role),
    next: toggleRole(search, role),
  }))
}

/** The orders, in Explorar's words, the default one first. */
const orderChoices = (search: NameSearch): ExploreChoice<NameSearch>[] =>
  (['ano', 'votos'] as const).map((order) => ({
    key: order,
    label: SORT_LABELS[order],
    on: order === (search.ordem ?? 'ano'),
    next: inOrder(search, order),
  }))

/** From how many titles on the grid has an order. */
const ORDERED_FROM = 7

/** The titles in one grid, under how many they are, their order and the
 * filters. */
function NameTitles({
  page,
  covers = {},
  loadCovers,
  search = {},
  onSearch,
}: GridProps & { page: NamePage }) {
  const titles = nameTitles(page, search)
  const all = nameTitles(page)
  const filters = roleChoices(page, search)
  const link = {
    hrefOf: (next: NameSearch) => nameHref(page.id, next),
    go: onSearch,
  }
  return (
    <section aria-label={NAME_PAGE.titles} className="flex flex-col gap-3">
      <div className="flex min-h-11 items-center justify-between gap-3">
        <h2 aria-live="polite" className="text-title-m tabular-nums">
          {NAME_PAGE.count(titles.length)}
        </h2>
        {all.length >= ORDERED_FROM && (
          <DisplayButton choices={orderChoices(search)} {...link} />
        )}
      </div>
      <KindRow
        kinds={search}
        held={kindsHeld(all)}
        hrefOf={(kinds) => link.hrefOf(withKinds(search, kinds))}
        onKinds={(kinds) => onSearch?.(withKinds(search, kinds))}
      />
      {filters.length > 0 && (
        <nav aria-label={NAME_PAGE.filters} className="flex flex-wrap gap-2">
          <ShelfChips choices={filters} {...link} />
        </nav>
      )}
      {titles.length === 0 && (
        <p className="text-body-m text-fg-2">{NONE_OF_KINDS}</p>
      )}
      <TitleGrid titles={titles} covers={covers} loadCovers={loadCovers} />
    </section>
  )
}

/** `load` as one title at a time: the titles asked in the same moment go in
 * one call. */
function onePoster(load: LoadCovers) {
  let films: string[] = []
  let reading: ReturnType<LoadCovers> | null = null
  return async (id: string) => {
    films.push(id)
    reading ??= Promise.resolve().then(() => {
      const asked = films
      films = []
      reading = null
      return load(asked)
    })
    const poster = (await reading)[id]
    // Not answered is not "TMDB has none" (null): the card asks again.
    if (poster === undefined) throw new Error('The poster was not read')
    return poster
  }
}

function TitleGrid({
  titles,
  covers,
  loadCovers = noCovers,
}: {
  titles: readonly NameFilm[]
  covers: Covers
  loadCovers?: LoadCovers
}) {
  const grid = usePosterGrid()
  const poster = useMemo(() => onePoster(loadCovers), [loadCovers])
  return (
    <VirtualGrid
      items={titles}
      keyOf={(film) => film.id}
      {...grid}
      label={NAME_PAGE.titles}
      ordered
      className="poster-grid relative"
      renderItem={(film, i, near) => (
        <NameTitle
          film={film}
          cover={covers[film.id]}
          readPoster={poster}
          near={near}
          priority={i === 0}
        />
      )}
    />
  )
}

/** A title of the name on the one title card (#2718). */
function NameTitle({
  film,
  cover,
  readPoster,
  near,
  priority,
}: {
  film: NameFilm
  /** The poster the page brought: null where TMDB has none, undefined when
   * the card reads it, once it is near the screen. */
  cover: string | null | undefined
  readPoster: (id: string) => Promise<string | null>
  near: boolean
  priority: boolean
}) {
  const { data: read = null } = useQuery({
    queryKey: ['name-poster', film.id],
    queryFn: () => readPoster(film.id),
    enabled: near && cover === undefined,
    staleTime: Infinity,
    retry: false,
  })
  const sizes = usePosterImage()
  const seen: SeenMark | null =
    film.viewer?.rating ?? (film.viewer?.seen ? 'seen' : null)
  const card = {
    id: film.id,
    title: film.title,
    kind: film.kind,
    anime: film.anime,
    year: film.year,
    poster: cover ?? read,
    imdbRating: film.imdbRating,
    seen,
  }
  return (
    <AppLink
      href={titlePath(film.id, film.kind)}
      aria-label={cardLabel(card)}
      className={CARD_LINK}
    >
      <FinderCard film={card} sizes={sizes} priority={priority} />
    </AppLink>
  )
}

/** The 404 of `/nome/<id>`: no name of the Catálogo has the id. */
export function UnknownName() {
  const { unknown } = NAME_PAGE
  return (
    <Page>
      <EmptyState
        icon="search"
        title={unknown.title}
        action={
          <AppLink
            href="/explorar"
            className={buttonClass({ variant: 'secondary' })}
          >
            {unknown.home}
          </AppLink>
        }
      >
        {unknown.lead}
      </EmptyState>
    </Page>
  )
}
