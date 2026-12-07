import { useState, type ReactNode } from 'react'
import type {
  NameFilm,
  NamePage,
  NamePageViewer,
  NameRoleFilms,
} from '@filmes/engine'
import { BILLBOARD } from './billboard.copy'
import { buttonClass } from './ds/button-class'
import { EmptyState } from './ds/empty-state'
import { Icon } from './ds/icons'
import { PageHeader } from './ds/page-header'
import { Segmented } from './ds/segmented'
import { NAME_PAGE } from './name-page.copy'
import { useBack } from './came-from'
import { BACK_TO_EXPLORE } from './tab-landings.copy'

// The name page (#474), `/nome/<id>`: a director's, writer's or actor's
// films, one section per role, newest first or, by the switch, the most
// voted first. Each film links to its page (`/filme/<id>`) and carries the
// Dono's Nota or Já visto. Her Ajuste on the name's roles and what she said
// of the name show above, read only. "Nova Sessão com <nome>" opens the
// new Sessão with the name in "Com" (#650, #930), and the IMDb reads as on
// the film page and the Cartaz: "7,4 IMDb · 28 mil votos". Redrawn on the
// design system in #992: the Sessão is the screen's one red button, the
// order a segmented control, and each film a row the whole width.

/** The screen's column, on the design system's canvas. */
function Page({ children }: { children: ReactNode }) {
  return (
    <div className="bg-canvas font-ui text-fg">
      <main className="mx-auto flex w-full max-w-page flex-col gap-6 px-4 pt-2 pb-10 min-[900px]:max-w-wide min-[900px]:pt-6">
        {children}
      </main>
    </div>
  )
}

/** The page, or the block that says the engine failed (`null`). */
export function NameScreen({ page }: { page: NamePage | null }) {
  return (
    <Page>
      {page === null ? (
        <div role="alert">
          <EmptyState icon="alert" title={NAME_PAGE.unavailableTitle}>
            {NAME_PAGE.unavailable}
          </EmptyState>
        </div>
      ) : (
        <NameBody page={page} />
      )}
    </Page>
  )
}

type Order = 'newest' | 'votes'

function NameBody({ page }: { page: NamePage }) {
  const [order, setOrder] = useState<Order>('newest')
  const roles = page.roles.map((role) => NAME_PAGE.roles[role.role])
  // From the film she came from, back to it (#1039).
  const back = useBack(BACK_TO_EXPLORE)
  return (
    <>
      <PageHeader
        title={page.name}
        lead={roles.length > 1 ? roles.join(' · ') : undefined}
        back={back}
      />
      <a
        href={`/sessoes/nova?com=${encodeURIComponent(page.id)}`}
        className={buttonClass({ size: 'lg' })}
      >
        {NAME_PAGE.newSession(page.name)}
      </a>
      {page.viewer && <ViewerPart viewer={page.viewer} />}
      <Segmented
        label={NAME_PAGE.order}
        value={order}
        onChange={setOrder}
        options={[
          { value: 'newest', label: NAME_PAGE.newest },
          { value: 'votes', label: NAME_PAGE.byVotes },
        ]}
      />
      {page.roles.map((role) => (
        <RoleSection key={role.role} role={role} byVotes={order === 'votes'} />
      ))}
    </>
  )
}

/** Her Ajuste on the name's roles and her Declarados on it, if any. */
function ViewerPart({ viewer }: { viewer: NamePageViewer }) {
  const lines = [
    ...viewer.adjustments.map((a) =>
      NAME_PAGE.adjustment(NAME_PAGE.roles[a.role], NAME_PAGE.levels[a.level]),
    ),
    ...viewer.statements.map((s) => NAME_PAGE.statement(s.text)),
  ]
  if (lines.length === 0) return null
  return (
    <section className="rounded-md border border-line bg-raised px-4 py-3">
      <h2 className="text-overline text-fg-2 uppercase">{NAME_PAGE.you}</h2>
      <ul aria-label={NAME_PAGE.you} className="mt-1 flex flex-col gap-1">
        {lines.map((line) => (
          <li key={line} className="text-body-m">
            {line}
          </li>
        ))}
      </ul>
    </section>
  )
}

/** The films most voted first; the engine's order (newest first) ties. */
const sorted = (films: readonly NameFilm[], byVotes: boolean) =>
  byVotes ? films.toSorted((a, b) => b.votes - a.votes) : films

function RoleSection({
  role,
  byVotes,
}: {
  role: NameRoleFilms
  byVotes: boolean
}) {
  const label = NAME_PAGE.roles[role.role]
  return (
    <section aria-label={label} className="flex flex-col gap-2">
      <div className="flex items-baseline gap-2 px-1">
        <h2 className="text-title-m">{label}</h2>
        <span className="text-caption text-fg-2 tabular-nums">
          {NAME_PAGE.count(role.films.length)}
        </span>
      </div>
      <ul className="overflow-hidden rounded-md border border-line bg-raised">
        {sorted(role.films, byVotes).map((film) => (
          <FilmRow key={film.id} film={film} />
        ))}
      </ul>
    </section>
  )
}

/** A row the whole width: the title links to the film's page, the
 * original under it, then the year, the IMDb, the billing and the Dono's
 * mark. */
function FilmRow({ film }: { film: NameFilm }) {
  const details = [
    ...(film.year ? [String(film.year)] : []),
    BILLBOARD.card.imdb(film.imdbRatingText, film.votesText),
    ...(film.billing ? [NAME_PAGE.billing(film.billing)] : []),
    ...markOf(film.viewer),
  ]
  return (
    <li className="relative flex min-h-14 items-center gap-3 px-4 py-2.5 transition-colors duration-(--duration-state) not-first:border-t not-first:border-line has-[a:hover]:bg-sunken">
      <span className="flex min-w-0 flex-1 flex-col">
        <a
          href={`/filme/${film.id}`}
          className="text-title-s text-fg no-underline font-stretch-semi-condensed after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-brand-ink"
        >
          {film.title}
        </a>
        {film.originalTitle && (
          <span className="text-caption text-fg-2 italic">
            {film.originalTitle}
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
          <a href="/explorar" className={buttonClass({ variant: 'secondary' })}>
            {unknown.home}
          </a>
        }
      >
        {unknown.lead}
      </EmptyState>
    </Page>
  )
}
