import { useState } from 'react'
import type {
  NameFilm,
  NamePage,
  NamePageViewer,
  NameRoleFilms,
} from '@filmes/engine'
import { BILLBOARD } from './billboard.copy'
import { buttonVariants } from './kit/button-variants'
import { PressedPill } from './kit/pressed-pill'
import { Alert } from './kit/status'
import { NAME_PAGE } from './name-page.copy'
import { FilmTitle } from './kit/film-title'

// The name page (#474), `/nome/<id>`: a director's, writer's or actor's
// films, one section per role, newest first or, by the toggle, the most
// voted first. Each film links to its page (`/filme/<id>`) and carries the
// Dono's Nota or Já visto. Her Ajuste on the name's roles and what she said
// of the name show above, read only. "Nova Sessão com <nome>" opens the
// new Sessão with the name in "Com" (#650, #930), and the IMDb reads as on
// the film page and the Cartaz: "7,4 IMDb · 28 mil votos".

/** The page, or the block that says the engine failed (`null`). Its
 * route is a wide one, so the column is the wide one too: the heading,
 * the films and the bar start on one edge (#921). */
export function NameScreen({ page }: { page: NamePage | null }) {
  return (
    <main className="mx-auto flex w-full max-w-page flex-col gap-2xl px-2xl py-3xl max-[480px]:px-lg min-[900px]:max-w-wide">
      {page === null ? (
        <Alert>{NAME_PAGE.unavailable}</Alert>
      ) : (
        <NameBody page={page} />
      )}
    </main>
  )
}

function NameBody({ page }: { page: NamePage }) {
  const [byVotes, setByVotes] = useState(false)
  return (
    <>
      <h1 className="font-display text-page-title text-balance">{page.name}</h1>
      <a
        href={`/sessoes/nova?com=${encodeURIComponent(page.id)}`}
        className={`${buttonVariants({ variant: 'option' })} self-start`}
      >
        {NAME_PAGE.newSession(page.name)}
      </a>
      {page.viewer && <ViewerPart viewer={page.viewer} />}
      <div className="self-start">
        <PressedPill pressed={byVotes} onChange={setByVotes}>
          {NAME_PAGE.byVotes}
        </PressedPill>
      </div>
      {page.roles.map((role) => (
        <RoleSection key={role.role} role={role} byVotes={byVotes} />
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
    <ul aria-label={NAME_PAGE.you} className="flex flex-col gap-xs">
      {lines.map((line) => (
        <li key={line}>{line}</li>
      ))}
    </ul>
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
    <section aria-label={label} className="flex flex-col gap-sm">
      <h2 className="font-display text-label text-ink-2 uppercase">{label}</h2>
      <ul className="flex flex-col gap-md">
        {sorted(role.films, byVotes).map((film) => (
          <FilmRow key={film.id} film={film} />
        ))}
      </ul>
    </section>
  )
}

/** The title linked to the film's page, the original under it, then the
 * year, the IMDb, the billing and the Dono's mark. */
function FilmRow({ film }: { film: NameFilm }) {
  const details = [
    ...(film.year ? [String(film.year)] : []),
    BILLBOARD.card.imdb(film.imdbRatingText, film.votesText),
    ...(film.billing ? [NAME_PAGE.billing(film.billing)] : []),
    ...markOf(film.viewer),
  ]
  return (
    <li className="flex flex-col">
      <FilmTitle
        title={film.title}
        original={film.originalTitle}
        href={`/filme/${film.id}`}
        titleClassName="font-semibold"
      />
      <span className="text-meta text-ink-2">{details.join(' · ')}</span>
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
    <main className="mx-auto flex w-full max-w-page flex-col gap-2xl px-2xl py-3xl min-[900px]:max-w-wide">
      <div className="flex flex-col gap-xs">
        <h1 className="font-display text-page-title text-balance">
          {unknown.title}
        </h1>
        <p className="max-w-[60ch] text-pretty text-ink-2">{unknown.lead}</p>
      </div>
      <a href="/" className={`${buttonVariants()} self-start`}>
        {unknown.home}
      </a>
    </main>
  )
}
