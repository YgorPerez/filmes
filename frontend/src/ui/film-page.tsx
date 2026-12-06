import type { FilmPage, FilmPageViewer, FilmPerson } from '@filmes/engine'
import type { FilmNotice, FilmRefusal } from '#/content/film-action'
import { Alert } from './kit/status'
import { BILLBOARD } from './billboard.copy'
import { EvidenceLine, LINK_CHIP, LINK_CHIP_FACE } from './billboard-card'
import { shortDate } from './dates'
import { FilmActions, FilmActionStatus } from './film-actions'
import { FILM_PAGE } from './film-page.copy'
import { buttonVariants } from './kit/button-variants'
import { Chip } from './kit/chip'
import { FilmCover } from './kit/film-cover'
import { FilmTitle } from './kit/film-title'

// The film page (#472), `/filme/<id>`: the poster, the titles, the chips
// and the IMDb as the film sheet has them, the synopsis whole, the credits
// (each name links to its page, `/nome/<QID>`), the series in release
// order, the awards and curated lists, and the logged-in Dono's own part:
// her Nota, Já visto, watchlist, Vetos and Declarados on the film, her Nota
// prevista and "Por que", and her actions on it (#473, `film-actions.tsx`).

/** The page, or the block that says the engine failed (`null`), with what
 * the last action did (`notice`) or why not (`refusal`). */
export function FilmScreen({
  page,
  notice,
  refusal,
}: {
  page: FilmPage | null
  notice?: FilmNotice
  refusal?: FilmRefusal
}) {
  return (
    <main className="mx-auto flex w-full max-w-[720px] flex-col gap-2xl px-2xl py-3xl max-[480px]:px-lg min-[900px]:max-w-[1040px]">
      <FilmActionStatus notice={notice} refusal={refusal} />
      {page === null ? (
        <Alert>{FILM_PAGE.unavailable}</Alert>
      ) : (
        <FilmBody page={page} />
      )}
    </main>
  )
}

function FilmBody({ page }: { page: FilmPage }) {
  return (
    <div className="grid gap-2xl min-[900px]:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <div className="flex flex-col gap-xl">
        <FilmHeader page={page} />
        {page.synopsis && (
          <p
            lang={page.synopsisLanguage === 'en' ? 'en' : undefined}
            className="max-w-[60ch] text-synopsis text-pretty"
          >
            {page.synopsis}
          </p>
        )}
        <Credits page={page} />
        {page.series.map((series) => (
          <SeriesList key={series.id} series={series} />
        ))}
        <Distinctions lines={[...page.awards, ...page.curatedLists]} />
      </div>
      {page.viewer && <ViewerPart film={page.id} viewer={page.viewer} />}
    </div>
  )
}

/** The poster beside the titles and the chips. */
function FilmHeader({ page }: { page: FilmPage }) {
  return (
    <div className="grid grid-cols-[112px_1fr] gap-xl min-[560px]:grid-cols-[180px_1fr]">
      <FilmCover
        poster={page.poster}
        title={page.title}
        eager
        className="w-full self-start"
      />
      <div className="flex min-w-0 flex-col gap-sm">
        <FilmTitle
          as="h1"
          title={page.title}
          original={page.originalTitle}
          titleClassName="font-display text-page-title text-balance"
        />
        <FilmChips page={page} />
      </div>
    </div>
  )
}

/** A series of films in release order, this one marked as the current. */
function SeriesList({ series }: { series: FilmPage['series'][number] }) {
  return (
    <section className="flex flex-col gap-xs">
      <h2 className="font-display text-label text-ink-2 uppercase">
        {FILM_PAGE.series(series.name)}
      </h2>
      <ol className="flex list-decimal flex-col gap-2xs pl-xl">
        {series.films.map((film) => {
          const label = `${film.title}${film.year ? ` (${film.year})` : ''}`
          return (
            <li key={film.id}>
              {film.current ? (
                <span aria-current="page" className="font-semibold">
                  {label}
                </span>
              ) : (
                <a href={`/filme/${film.id}`} className="underline">
                  {label}
                </a>
              )}
            </li>
          )
        })}
      </ol>
    </section>
  )
}

/** Awards and curated lists, or nothing when the film has none. */
function Distinctions({ lines }: { lines: readonly string[] }) {
  if (lines.length === 0) return null
  return (
    <section className="flex flex-col gap-xs">
      <h2 className="font-display text-label text-ink-2 uppercase">
        {FILM_PAGE.distinctions}
      </h2>
      <ul className="text-meta text-ink-2">
        {lines.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
    </section>
  )
}

/** Year, duration and genres as chips (a genre is plain text), then the
 * IMDb with its votes and the trailer, as links. */
function FilmChips({ page }: { page: FilmPage }) {
  const chips = [
    ...(page.year ? [String(page.year)] : []),
    ...(page.duration ? [page.duration] : []),
    ...page.genres,
  ]
  return (
    <div className="flex flex-wrap items-center gap-x-xs">
      {chips.map((chip) => (
        <Chip key={chip}>{chip}</Chip>
      ))}
      <LinkChip href={page.imdbUrl}>
        {BILLBOARD.card.imdb(page.imdbRatingText, page.votesText)}
      </LinkChip>
      {page.trailer && (
        <LinkChip href={page.trailer}>{BILLBOARD.card.trailer}</LinkChip>
      )}
    </div>
  )
}

/** A chip that opens an outside page in a new tab. */
function LinkChip({ href, children }: { href: string; children: string }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className={LINK_CHIP}
    >
      <span className={LINK_CHIP_FACE}>{children}</span>
    </a>
  )
}

/** Direção, Roteiro and Elenco, each name a link to its page. */
function Credits({ page }: { page: FilmPage }) {
  const rows: Array<[string, readonly FilmPerson[]]> = [
    [FILM_PAGE.directors, page.directors],
    [FILM_PAGE.writers, page.writers],
    [FILM_PAGE.cast, page.cast],
  ]
  const shown = rows.filter(([, people]) => people.length > 0)
  if (shown.length === 0) return null
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-lg gap-y-xs">
      {shown.map(([label, people]) => (
        <div key={label} className="contents">
          <dt className="font-display text-label text-ink-2 uppercase">
            {label}
          </dt>
          <dd>
            <PeopleLinks people={people} />
          </dd>
        </div>
      ))}
    </dl>
  )
}

/** Names separated by commas, each a link to `/nome/<QID>`. */
function PeopleLinks({ people }: { people: readonly FilmPerson[] }) {
  return people.map((person, index) => (
    <span key={person.id}>
      {index > 0 && ', '}
      <a href={`/nome/${person.id}`} className="underline">
        {person.name}
      </a>
    </span>
  ))
}

/** The Dono's own part: her Fatos on the film, then her Nota prevista and
 * "Por que", then what she can do with the film. */
function ViewerPart({
  film,
  viewer,
}: {
  film: string
  viewer: FilmPageViewer
}) {
  const facts = viewerFacts(viewer)
  return (
    <section
      aria-label={FILM_PAGE.you}
      className="flex flex-col gap-lg border-t border-dashed border-rule pt-lg min-[900px]:border-t-0 min-[900px]:pt-0"
    >
      {facts.length > 0 && (
        <ul className="flex flex-col gap-xs">
          {facts.map((fact) => (
            <li key={fact}>{fact}</li>
          ))}
        </ul>
      )}
      {viewer.predicted && (
        <p className="text-meta text-ink-2">
          {FILM_PAGE.predicted(viewer.predicted.text, viewer.predicted.raters)}
        </p>
      )}
      <WhyLines lines={viewer.lines} />
      <FilmActions film={film} viewer={viewer} />
    </section>
  )
}

/** Her Nota (or Já visto), watchlist, Vetos and Declarados, as lines. */
function viewerFacts(viewer: FilmPageViewer): string[] {
  const seen = viewer.rating
    ? [FILM_PAGE.rating(viewer.rating.text, shortDate(viewer.rating.date))]
    : viewer.seen
      ? [FILM_PAGE.seen(shortDate(viewer.seen.date))]
      : []
  return [
    ...seen,
    ...(viewer.watchlist ? [FILM_PAGE.watchlist(viewer.watchlist.source)] : []),
    ...viewer.vetoes.map((v) => FILM_PAGE.veto(v.text, v.target)),
    ...viewer.statements.map((s) => FILM_PAGE.statement(s.text)),
  ]
}

/** "Por que": every Evidência line, or "sem fato". */
function WhyLines({ lines }: { lines: FilmPageViewer['lines'] }) {
  return (
    <div className="flex flex-col gap-sm">
      <h2 className="font-display text-label text-ink-2 uppercase">
        {FILM_PAGE.why}
      </h2>
      {lines.length === 0 ? (
        <p className="text-evidence text-ink-2">{FILM_PAGE.withoutFact}</p>
      ) : (
        <ul aria-label={FILM_PAGE.why} className="flex flex-col gap-2.25">
          {lines.map((line) => (
            <EvidenceLine
              key={`${line.text}:${line.source ?? ''}`}
              line={{ ...line, people: [] }}
              people={new Map()}
            />
          ))}
        </ul>
      )}
    </div>
  )
}

/** The 404 of `/filme/<id>`: the Catálogo has no such film. */
export function UnknownFilm() {
  const { unknown } = FILM_PAGE
  return (
    <main className="mx-auto flex w-full max-w-[720px] flex-col gap-2xl px-2xl py-3xl">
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
