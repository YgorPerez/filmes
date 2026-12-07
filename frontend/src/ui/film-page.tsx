import type {
  FilmPage,
  FilmPageViewer,
  FriendsWatched as FriendsWatchedData,
} from '@filmes/engine'
import type { FilmNotice, FilmRefusal } from '#/content/film-action'
import type { ShowDone } from '#/content/show-progress'
import { AgeRating } from './age-rating'
import { FilmDetails } from './film-details'
import { Alert } from './kit/status'
import { BILLBOARD } from './billboard.copy'
import { EvidenceLine, LINK_CHIP, LINK_CHIP_FACE } from './billboard-card'
import { shortDate } from './dates'
import { FilmActions, FilmActionStatus } from './film-actions'
import { FILM_PAGE } from './film-page.copy'
import { buttonVariants } from './kit/button-variants'
import { Chip } from './kit/chip'
import { FilmCover } from './kit/film-cover'
import { ShowSeasons } from './show-seasons'
import { FilmTitle } from './kit/film-title'
import { TmdbImage } from './kit/tmdb-image'
import { FriendsWatched } from './friends-watched'

// The film page (#472), `/filme/<id>`: the poster, the titles, the chips
// and the IMDb as the film sheet has them, the synopsis whole, the credits
// (each name links to its page, `/nome/<QID>`), the series in release
// order, the awards and curated lists, and the logged-in Dono's own part:
// her Nota, Já visto, watchlist, Vetos and Declarados on the film, her Nota
// prevista and "Por que", and her actions on it (#473, `film-actions.tsx`).
//
// A Série de TV (#529) has the same page at `/serie/<id>`: its year range
// and episode length in the chips, its seasons with the viewer's progress
// and "Marcar até aqui" (`ShowSeasons`), and her Evidência and Nota prevista
// as a film's.
//
// The map #453 (#570) adds the Ficha técnica in full, in place of the
// page's own credits; the TMDB backdrop behind the header, under a dark
// scrim (no backdrop, the plain header); the ClassInd badge beside the
// year and the duration; and the critics' score with the distinctions.
//
// The map #459 (#600) adds, in her part, "Registrar no diário" (the
// Diário's form with the film picked) and "Amigos que viram" under it.
//
// The critique (#930): one column, her part right under the synopsis (two
// columns left the Ficha's side empty under it); the list of her Evidência
// is "Por que você vai gostar" only on a film she has not seen and whose
// strongest line is for it, else "O que o filmes sabe"; her Letterboxd's
// tags and review are hers, not sentences she said.

/** The page, or the block that says the engine failed (`null`), with what
 * the last action did (`notice`) or why not (`refusal`); without `friends`
 * (not read, or the read failed), no "Amigos que viram". A show's page
 * (#529) takes what its last marking did (`done`). */
export function FilmScreen({
  page,
  notice,
  refusal,
  friends = null,
  done,
}: {
  page: FilmPage | null
  notice?: FilmNotice
  refusal?: FilmRefusal
  friends?: FriendsWatchedData | null
  done?: ShowDone
}) {
  return (
    <main className="mx-auto flex w-full max-w-[720px] flex-col gap-2xl px-2xl py-3xl max-[480px]:px-lg">
      <FilmActionStatus
        notice={notice}
        refusal={refusal}
        kind={page?.kind ?? 'film'}
      />
      {page === null ? (
        <Alert>{FILM_PAGE.unavailable}</Alert>
      ) : (
        <FilmBody page={page} friends={friends} done={done} />
      )}
    </main>
  )
}

function FilmBody({
  page,
  friends,
  done,
}: {
  page: FilmPage
  friends: FriendsWatchedData | null
  done?: ShowDone
}) {
  return (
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
      {page.viewer && (
        <ViewerPart
          film={page.id}
          kind={page.kind}
          viewer={page.viewer}
          friends={friends}
        />
      )}
      {page.kind === 'show' && <ShowSeasons page={page} done={done} />}
      {page.series.map((series) => (
        <SeriesList key={series.id} series={series} />
      ))}
      <Lines
        heading={FILM_PAGE.distinctions}
        lines={[...page.awards, ...page.curatedLists]}
      />
      <Lines heading={FILM_PAGE.critics} lines={page.critics} />
      <FilmDetails details={page.details} />
    </div>
  )
}

/** The header, on the backdrop when TMDB has one: the case's black over
 * it keeps the titles readable, and `data-theme="dark"` turns the ink
 * light in both themes. */
function FilmHeader({ page }: { page: FilmPage }) {
  const { backdrop } = page.details
  if (!backdrop) return <HeaderGrid page={page} />
  return (
    <div
      data-theme="dark"
      data-testid="film-backdrop"
      className="relative isolate overflow-hidden rounded-case p-xl max-[480px]:p-lg"
    >
      <TmdbImage
        src={backdrop}
        kind="backdrop"
        sizes="(min-width: 720px) 720px, 100vw"
        load="eager"
        alt=""
        className="absolute inset-0 -z-10 size-full object-cover"
      />
      <div aria-hidden="true" className="absolute inset-0 -z-10 bg-case/75" />
      <HeaderGrid page={page} />
    </div>
  )
}

/** The poster beside the titles and the chips. */
function HeaderGrid({ page }: { page: FilmPage }) {
  return (
    <div className="grid grid-cols-[112px_1fr] gap-xl min-[560px]:grid-cols-[180px_1fr]">
      <FilmCover
        poster={page.poster}
        title={page.title}
        sizes="(min-width: 560px) 180px, 112px"
        load="priority"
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
                <a href={`/filme/${film.id}`} className="tap-target underline">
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

/** Awards and curated lists, or the critics' score; nothing when the film
 * has none. */
function Lines({
  heading,
  lines,
}: {
  heading: string
  lines: readonly string[]
}) {
  if (lines.length === 0) return null
  return (
    <section className="flex flex-col gap-xs">
      <h2 className="font-display text-label text-ink-2 uppercase">
        {heading}
      </h2>
      <ul className="text-meta text-ink-2">
        {lines.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
    </section>
  )
}

/** Year, duration, the ClassInd badge and genres as chips (a genre is
 * plain text), then the IMDb with its votes and the trailer, as links. */
function FilmChips({ page }: { page: FilmPage }) {
  const facts = page.kind === 'show' ? showFacts(page) : filmFacts(page)
  const { ageRating } = page.details
  return (
    <div className="flex flex-wrap items-center gap-x-xs gap-y-2xs">
      {facts.map((chip) => (
        <Chip key={chip}>{chip}</Chip>
      ))}
      {ageRating && <AgeRating rating={ageRating} />}
      {page.genres.map((chip) => (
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

const filmFacts = (page: FilmPage) => [
  ...(page.year ? [String(page.year)] : []),
  ...(page.duration ? [page.duration] : []),
]

/** A show's span and its episodes' length (#529). */
const showFacts = (page: FilmPage) => [
  ...(page.year ? [FILM_PAGE.years(page.year, page.endYear)] : []),
  ...(page.duration ? [FILM_PAGE.episodeLength(page.duration)] : []),
]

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

/** The Dono's own part: "Registrar no diário", her Fatos on the film,
 * then her Nota prevista and "Por que", what she can do with the film, and
 * "Amigos que viram". */
function ViewerPart({
  film,
  kind,
  viewer,
  friends,
}: {
  film: string
  kind: FilmPage['kind']
  viewer: FilmPageViewer
  friends: FriendsWatchedData | null
}) {
  // On a show, her progress says what she watched, beside the seasons.
  const facts = viewerFacts(
    kind === 'show' ? { ...viewer, seen: null } : viewer,
  )
  return (
    <section
      aria-label={kind === 'show' ? FILM_PAGE.youShow : FILM_PAGE.you}
      className="flex flex-col gap-lg border-y border-dashed border-rule py-lg"
    >
      <a
        href={`/diario?filme=${encodeURIComponent(film)}`}
        className={`${buttonVariants()} self-start`}
      >
        {FILM_PAGE.logDiary}
      </a>
      {facts.length > 0 && (
        <ul className="flex flex-col gap-xs">
          {facts.map((fact) => (
            <li key={fact}>{fact}</li>
          ))}
        </ul>
      )}
      <Reviews statements={viewer.statements} />
      {viewer.predicted && (
        <p className="text-meta text-ink-2">
          {FILM_PAGE.predicted(viewer.predicted.text, viewer.predicted.raters)}
        </p>
      )}
      <WhyLines kind={kind} viewer={viewer} />
      <FilmActions film={film} viewer={viewer} kind={kind} />
      {friends && <FriendsWatched friends={friends} />}
    </section>
  )
}

/** Her Nota (or Já visto), watchlist, Vetos, Declarados and Letterboxd
 * tags, as lines; her reviews are `Reviews`. */
function viewerFacts(viewer: FilmPageViewer): string[] {
  const tags = viewer.statements
    .filter((s) => s.kind === 'tag')
    .map((s) => s.text)
  const seen = viewer.rating
    ? [FILM_PAGE.rating(viewer.rating.text, shortDate(viewer.rating.date))]
    : viewer.seen
      ? [FILM_PAGE.seen(shortDate(viewer.seen.date))]
      : []
  return [
    ...seen,
    ...(viewer.watchlist ? [FILM_PAGE.watchlist(viewer.watchlist.source)] : []),
    ...viewer.vetoes.map((v) => FILM_PAGE.veto(v.text, v.target)),
    ...viewer.statements
      .filter((s) => s.kind === 'said')
      .map((s) => FILM_PAGE.statement(s.text)),
    ...(tags.length > 0 ? [FILM_PAGE.tags([...new Set(tags)])] : []),
  ]
}

/** Her reviews from the Letterboxd, each as her own text: no quotes
 * around it, which nested with the quotes inside it. */
function Reviews({ statements }: { statements: FilmPageViewer['statements'] }) {
  const reviews = statements.filter((s) => s.kind === 'review')
  if (reviews.length === 0) return null
  return (
    <section aria-label={FILM_PAGE.review} className="flex flex-col gap-xs">
      <h2 className="font-display text-label text-ink-2 uppercase">
        {FILM_PAGE.review}
      </h2>
      {reviews.map((review) => (
        <blockquote
          key={review.id}
          className="max-w-[60ch] border-l-2 border-rule pl-md whitespace-pre-line text-pretty"
        >
          {review.text}
        </blockquote>
      ))}
    </section>
  )
}

/** The list's title: "Por que você vai gostar" only while it reads as
 * that, on a film she has not seen and whose strongest line is for it. */
const whyTitle = (viewer: FilmPageViewer) =>
  viewer.seen || viewer.rating || viewer.lines[0]?.against
    ? FILM_PAGE.whyNeutral
    : FILM_PAGE.why

/** "Por que": every Evidência line, or "sem fato". */
function WhyLines({
  kind,
  viewer,
}: {
  kind: FilmPage['kind']
  viewer: FilmPageViewer
}) {
  const { lines } = viewer
  const title = whyTitle(viewer)
  return (
    <div className="flex flex-col gap-sm">
      <h2 className="font-display text-label text-ink-2 uppercase">{title}</h2>
      {lines.length === 0 ? (
        <p className="text-evidence text-ink-2">
          {kind === 'show' ? FILM_PAGE.withoutFactShow : FILM_PAGE.withoutFact}
        </p>
      ) : (
        <ul aria-label={title} className="flex flex-col gap-2.25">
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
