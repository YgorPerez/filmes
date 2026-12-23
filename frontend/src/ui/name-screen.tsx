import { type ReactNode, useState } from 'react'
import type {
  NamePage,
  NamePerson,
  NamePageViewer,
  NameFilm,
  NameRole,
} from '@filmes/engine'
import { EmptyState } from './ds/notice'
import { NAME_PAGE } from './name-words'
import { useTitleBack } from './title-back'
import { PageHeader } from './ds/page-header'
import { AppLink } from './ds/button'
import { buttonClass, PAGE_ACTION } from './ds/button-class'
import { Icon } from './ds/icons'
import { Segmented } from './ds/segmented'
import { initialsOf } from './social-queries'
import { CHOICE_PATH } from '#/content/person-action'
import { ShelfRow, ShelfItem } from './ds/shelf-row'
import { hasMore, shelfOf } from '#/content/gallery-search'
import { type SeenMark, cardLabel } from '@filmes/finder/title-card'
import { CARD_LINK, FinderCard } from './ds/finder-card'
import { imdbLine } from './ds/nota'

// The name page (#474), `/nome/<id>`: a director's, writer's or actor's films, newest first or, by the switch, the most
// voted first: one list, each film once with its roles (#1232). Each film links to its page (`/filme/<id>`) and carries the
// Dono's Nota or Já visto. What she said of the name shows above, and her elo weight on a role of it (#1300) only when it
// changes the name's films for her, saying how (#1598), one short line per elo with "Mudar" on the box's heading, so the
// films start higher (#1654). "Nova Sessão com <nome>" opens the new Sessão with the name in "Com" (#650, #930), and the
// IMDb reads as on the film page and the Cartaz: "7,4 IMDb · 28 mil votos". Redrawn on the design system in #992: the Sessão
// is the screen's one red button, the order a segmented control, and each film a row the whole width. Since #1368 each role
// opens as a shelf of its 6 newest films, with posters, and the one list of them all is folded under "Todos os N filmes",
// which a role's "Ver todos" opens. Since #1536 the name opens with her photo from TMDB (her initials without one), her
// birth and the first lines of her biography, the English one marked `lang="en"`. Anyone opens it (#1633), as the film's
// page (#1175): a guest of the Link da Sessão taps a name in a film's sheet and reads the Catálogo's part, with no Dono
// data, no "Nova Sessão com" and no way back into the app; from a vote's card, the way back is "Voltar à votação" (#1585),
// and Back comes to that card.

/** The fold of the whole list, which "Ver todos" opens. */
const ALL_ID = 'todos-os-filmes'

type Covers = Readonly<Record<string, string | null>>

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

/** The page, or the block that says the engine failed (`null`). */
export function NameScreen({
  page,
  covers = {},
  visitor = false,
}: {
  page: NamePage | null
  /** The shelves' posters by film id (#1368). */
  covers?: Covers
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
        <NameBody page={page} covers={covers} visitor={visitor} />
      )}
    </Page>
  )
}

type Order = 'newest' | 'votes'

/** The head: the way back, the name and her roles, what TMDB says of her and, for a Dono, "Nova Sessão com" her. */
function NameHead({ page, visitor }: { page: NamePage; visitor: boolean }) {
  const roles = page.roles.map((role) => NAME_PAGE.roles[role.role])
  const { back } = useTitleBack(visitor)
  return (
    <>
      <PageHeader
        title={page.name}
        lead={roles.length > 1 ? roles.join(' · ') : undefined}
        back={back}
      />
      <PersonPart name={page.name} person={page.person} />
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

function NameBody({
  page,
  covers,
  visitor,
}: {
  page: NamePage
  covers: Covers
  visitor: boolean
}) {
  const [order, setOrder] = useState<Order>('newest')
  const [all, setAll] = useState(false)
  const films = filmsOf(page)
  return (
    <>
      <NameHead page={page} visitor={visitor} />
      {page.viewer && <NamePageViewerPart page={page} viewer={page.viewer} />}
      {page.roles.map((role) => (
        <RoleShelf
          key={role.role}
          role={role}
          covers={covers}
          onAll={() => setAll(true)}
        />
      ))}
      <details
        id={ALL_ID}
        open={all}
        onToggle={(event) => setAll(event.currentTarget.open)}
        className="group scroll-mt-6"
      >
        <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-sm text-control-m text-fg focus-visible:outline-2 focus-visible:outline-brand-ink [&::-webkit-details-marker]:hidden">
          <Icon
            name="chevronRight"
            size={20}
            className="shrink-0 text-fg-2 transition-transform duration-(--duration-state) group-open:rotate-90"
          />
          {NAME_PAGE.all(films.length)}
        </summary>
        <div className="flex flex-col gap-4 pt-3">
          <Segmented
            label={NAME_PAGE.order}
            value={order}
            onChange={setOrder}
            options={[
              { value: 'newest', label: NAME_PAGE.newest },
              { value: 'votes', label: NAME_PAGE.byVotes },
            ]}
          />
          <FilmsSection
            films={films}
            withRoles={page.roles.length > 1}
            byVotes={order === 'votes'}
          />
        </div>
      </details>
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

/** The photo, or the initials, beside the birth line and the first lines of the biography (#1536). Without anything from
 * TMDB, the initials alone. */
function PersonPart({
  name,
  person,
}: {
  name: string
  person: NamePerson | null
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
      {(born !== null || person?.biography) && (
        <div className="flex min-w-0 flex-col gap-1">
          {born !== null && <p className="text-body-m text-fg">{born}</p>}
          {person?.biography && (
            <p
              lang={person.biography.language}
              className="line-clamp-5 max-w-[60ch] text-body-m text-pretty text-fg-2"
            >
              {person.biography.text}
            </p>
          )}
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

/** A role's shelf: its newest films as posters, the year under each, and
 * "Ver todos" when it has more, which opens the whole list. */
function RoleShelf({
  role,
  covers,
  onAll,
}: {
  role: NamePage['roles'][number]
  covers: Covers
  onAll: () => void
}) {
  return (
    <ShelfRow
      title={NAME_PAGE.roles[role.role]}
      aside={
        hasMore(role) && (
          <AppLink
            href={`#${ALL_ID}`}
            onClick={onAll}
            aria-label={NAME_PAGE.seeAllLabel(NAME_PAGE.roles[role.role])}
            className="inline-flex min-h-11 items-center px-2 text-control-s text-fg-2 underline underline-offset-4 hover:text-fg"
          >
            {NAME_PAGE.seeAll}
          </AppLink>
        )
      }
    >
      {shelfOf(role).map((film) => (
        <ShelfItem key={film.id}>
          <RoleCard film={film} poster={covers[film.id] ?? null} />
        </ShelfItem>
      ))}
    </ShelfRow>
  )
}

/** A film of a role's shelf on the one title card (#2718). */
function RoleCard({ film, poster }: { film: NameFilm; poster: string | null }) {
  const seen: SeenMark | null =
    film.viewer?.rating ?? (film.viewer?.seen ? 'seen' : null)
  const card = {
    id: film.id,
    title: film.title,
    year: film.year,
    poster,
    imdbRating: film.imdbRating,
    seen,
  }
  return (
    <AppLink
      href={`/filme/${film.id}`}
      aria-label={cardLabel(card)}
      className={CARD_LINK}
    >
      <FinderCard film={card} />
    </AppLink>
  )
}

/** A film of the name with every role she has on it. */
interface FilmRoles {
  readonly film: NameFilm
  readonly roles: ReadonlyArray<{ role: NameRole; billing: number | null }>
}

/** The newest first, films without a year last; the most voted, then the
 * id, tie: the engine's order of each role, over all of them. */
const newestFirst = (a: NameFilm, b: NameFilm) =>
  (a.year === null ? 1 : 0) - (b.year === null ? 1 : 0) ||
  (b.year ?? 0) - (a.year ?? 0) ||
  b.votes - a.votes ||
  (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)

/** Each film once, with its roles in the page's order (#1232). */
function filmsOf(page: NamePage): FilmRoles[] {
  const byId = new Map<string, FilmRoles>()
  for (const { role, films } of page.roles)
    for (const film of films) {
      const roles = byId.get(film.id)?.roles ?? []
      byId.set(film.id, {
        film,
        roles: [...roles, { role, billing: film.billing }],
      })
    }
  return [...byId.values()].toSorted((a, b) => newestFirst(a.film, b.film))
}

function FilmsSection({
  films,
  withRoles,
  byVotes,
}: {
  films: readonly FilmRoles[]
  withRoles: boolean
  byVotes: boolean
}) {
  const shown = byVotes
    ? films.toSorted((a, b) => b.film.votes - a.film.votes)
    : films
  return (
    <section aria-label={NAME_PAGE.films} className="flex flex-col gap-2">
      <div className="flex items-baseline gap-2 px-1">
        <h2 className="text-title-m">{NAME_PAGE.films}</h2>
        <span className="text-caption text-fg-2 tabular-nums">
          {NAME_PAGE.count(films.length)}
        </span>
      </div>
      <ul className="overflow-hidden rounded-md border border-line bg-raised">
        {shown.map((entry) => (
          <FilmRow key={entry.film.id} entry={entry} withRoles={withRoles} />
        ))}
      </ul>
    </section>
  )
}

/** "Direção, roteiro e 3º no elenco". */
const rolesText = (roles: FilmRoles['roles']) =>
  NAME_PAGE.rolesLine(
    roles.map(({ role, billing }) =>
      billing === null
        ? NAME_PAGE.roles[role].toLowerCase()
        : NAME_PAGE.billing(billing),
    ),
  )

/** A row the whole width: the title links to the film's page, the original under it, then her roles on it (when she has more
 * than one on the page), the year, the IMDb, the billing and the Dono's mark. */
function FilmRow({
  entry: { film, roles },
  withRoles,
}: {
  entry: FilmRoles
  withRoles: boolean
}) {
  const details = [
    ...(film.year ? [String(film.year)] : []),
    imdbLine(film.imdbRatingText, film.votesText),
    ...(!withRoles && film.billing ? [NAME_PAGE.billing(film.billing)] : []),
    ...markOf(film.viewer),
  ]
  return (
    <li className="relative flex min-h-14 items-center gap-3 px-4 py-2.5 transition-colors duration-(--duration-state) not-first:border-t not-first:border-line has-[a:hover]:bg-sunken">
      <span className="flex min-w-0 flex-1 flex-col">
        <AppLink
          href={`/filme/${film.id}`}
          className="text-title-s text-fg no-underline font-stretch-semi-condensed after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-brand-ink"
        >
          {film.title}
        </AppLink>
        {film.originalTitle && (
          <span className="text-caption text-fg-2 italic">
            {film.originalTitle}
          </span>
        )}
        {withRoles && (
          <span className="mt-0.5 text-caption text-fg">
            {rolesText(roles)}
          </span>
        )}
        <span className="mt-0.5 text-caption text-fg-2 tabular-nums">
          {details.join(' · ')}
        </span>
      </span>
      <Icon name="chevronRight" size={20} className="shrink-0 text-fg-2" />
    </li>
  )
}

function markOf(viewer: NameFilm['viewer']): string[] {
  if (viewer?.rating) return [NAME_PAGE.rated(viewer.rating)]
  return viewer?.seen ? [NAME_PAGE.seen] : []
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
