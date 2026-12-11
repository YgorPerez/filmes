import type {
  FilmPage,
  FilmPageViewer,
  FriendsWatched as FriendsWatchedData,
  WatchProviders,
} from '@filmes/engine'
import { useId, type ReactNode } from 'react'
import type { FilmNotice, FilmRefusal } from '#/content/film-action'
import { titlePath } from '#/content/paths'
import type { ShowDone } from '#/content/show-progress'
import type { FilmSocial as FilmSocialData } from '#/platform/film-page'
import { FactsAgeRating } from './age-rating'
import { EvidenceKey, EvidenceLine } from './ds/evidence-line'
import { FilmHeader, FilmHeaderSkeleton } from './ds/film-header'
import { Skeleton, SkeletonText } from './ds/skeleton'
import { shortDate } from './dates'
import { ownSourceText } from './source-text'
import { declaredOf } from './film-declared'
import { FilmActions, FilmActionStatus, FilmLinks } from './film-actions'
import { FILM_PAGE } from './film-page.copy'
import {
  fichaOf,
  sectionsOf,
  SECTION_IDS,
  SECTION_SCROLL,
} from './film-sections'
import { FilmSocial } from './film-social'
import { FilmViewDetails } from './film-view-details'
import { FilmShortcuts, FilmSignIn } from './film-view-open'
import { FilmViewWatch } from './film-view-watch'
import { FriendsWatched } from './friends-watched'
import { ShowSeasons } from './show-seasons'

// A film's (or a Série de TV's) whole page (#990), one component for
// `/filme/<id>`, `/serie/<id>` and the Galeria's sheet. Mobile first, in
// the design system, in the order the phone reads it:
//
// 1. the head: the backdrop fading into the room, the poster, the title
//    (the Brazilian one, the original under it), the facts that matter
//    (year, duration, genres, the ClassInd seal) and the two Notas;
// 2. her part, right under it and so in the thumb's reach: the first
//    button (#970), the one-tap actions, her 1 to 10 Nota, what the last
//    one did, and what the app knows she did with the film;
// 3. Onde assistir, the synopsis, and "Por que" with every line of her
//    Evidência (#472);
// 4. then the rest: the seasons of a show (#529), Amigos que viram (#600),
//    the Listas it is in and whose Favoritos (#1174),
//    what she thinks in words, the film series, the prizes and lists, the
//    critics, the Ficha técnica (#570), and the film elsewhere.
//
// Nothing here needs the JavaScript: every action is a form that posts and
// comes back to the page (#473), every link a link.

export type FilmViewProps = {
  page: FilmPage
  /** Amigos que viram; null when not read or the read failed. */
  friends?: FriendsWatchedData | null
  /** Onde assistir; null when TMDB did not answer. */
  providers?: WatchProviders | null
  /** The Listas it is in and whose Favoritos (#1174); null when not read. */
  social?: FilmSocialData | null
  /** What the last action did, or why not. */
  notice?: FilmNotice
  refusal?: FilmRefusal
  /** What a show's last marking did (#529). */
  done?: ShowDone
  /** The title's heading: `h1` on the page, `h2` in the sheet. */
  heading?: 'h1' | 'h2'
  /** The page's whole address (#1175): with it, the shortcuts to the
   * sections and the share button under the title. The sheet has none. */
  address?: string
  /** Nobody is logged in (#1175): the way in where her part would be. */
  visitor?: boolean
  /** Opened from a Session (#1534): the night's actions (`top`), right
   * under the head, and each Presente's Evidência (`people`), after "Por
   * que". */
  session?: { top?: ReactNode; people?: ReactNode }
}

const factsOf = (page: FilmPage) =>
  [
    ...(page.year
      ? [
          page.kind === 'show'
            ? FILM_PAGE.years(page.year, page.endYear)
            : String(page.year),
        ]
      : []),
    ...(page.duration
      ? [
          page.kind === 'show'
            ? FILM_PAGE.episodeLength(page.duration)
            : page.duration,
        ]
      : []),
    ...(page.genres.length > 0 ? [page.genres.join(', ')] : []),
  ].join(' · ')

/** What the page's header shows of the film. */
const headerFilm = (page: FilmViewProps['page']) => ({
  title: page.title,
  originalTitle: page.originalTitle,
  facts: factsOf(page),
  posterUrl: page.poster,
  backdropUrl: page.details.backdrop,
  imdb: page.imdbRating,
  imdbVotes: FILM_PAGE.votes(page.votesText),
  imdbHref: page.imdbUrl,
  // Once she rated the film, her Nota says it; the prediction goes (#1422).
  predicted: page.viewer?.rating
    ? null
    : (page.viewer?.predicted?.value ?? null),
})

// From a 56rem column (the page from 900px, never the Galeria's sheet,
// #1360), two columns under the head: her part and Onde assistir at the
// left, in a 20rem column, so every button of hers is in one grid of that
// width; the synopsis, "Por que", the Ficha and the rest at the right.
// Under it, the two wrappers are `contents`: the phone reads the same one
// column, in the same order.
const COLUMNS =
  'contents @min-[56rem]:grid @min-[56rem]:grid-cols-[20rem_minmax(0,1fr)] @min-[56rem]:items-start @min-[56rem]:gap-x-10'
const SIDE =
  'contents @min-[56rem]:flex @min-[56rem]:flex-col @min-[56rem]:gap-8'
const READ =
  'contents @min-[56rem]:flex @min-[56rem]:min-w-0 @min-[56rem]:flex-col @min-[56rem]:gap-8'

export function FilmView({
  page,
  friends = null,
  providers = null,
  social = null,
  notice,
  refusal,
  done,
  heading = 'h1',
  address,
  visitor = false,
  session,
}: FilmViewProps) {
  const { viewer } = page
  return (
    <article className="@container flex flex-col gap-8 font-ui text-fg">
      <FilmHeader
        as={heading}
        bleed
        film={headerFilm(page)}
        badge={<FactsAgeRating details={page.details} />}
      />
      {address && (
        <FilmShortcuts
          sections={sectionsOf(page, providers)}
          url={address}
          title={page.title}
        />
      )}
      {session?.top}
      <div className={COLUMNS}>
        <div className={SIDE}>
          <OwnPart
            page={page}
            notice={notice}
            refusal={refusal}
            visitor={visitor}
          />
          <FilmViewWatch providers={providers} />
        </div>
        <div className={READ}>
          {page.synopsis && (
            <p
              id={SECTION_IDS.synopsis}
              lang={page.synopsisLanguage === 'en' ? 'en' : undefined}
              className={`max-w-[65ch] text-body-l text-pretty ${SECTION_SCROLL}`}
            >
              {page.synopsis}
            </p>
          )}
          {viewer && <WhyLines viewer={viewer} />}
          {session?.people}
          {page.kind === 'show' && <ShowSeasons page={page} done={done} />}
          {friends && <FriendsWatched friends={friends} kind={page.kind} />}
          {social && <FilmSocial social={social} kind={page.kind} />}
          {page.series.map((series) => (
            <SeriesList key={series.id} series={series} />
          ))}
          <Lines
            heading={FILM_PAGE.distinctions}
            lines={[...page.awards, ...page.curatedLists]}
          />
          <Lines heading={FILM_PAGE.critics} lines={page.critics} />
          <FilmViewDetails details={fichaOf(page)} />
          <FilmLinks film={page.id} kind={page.kind} trailer={page.trailer} />
        </div>
      </div>
    </article>
  )
}

/** Under the head: her part; for a visitor, the way in (#1175); and with
 * no viewer otherwise (the sheet of a read that had none), only what the
 * last action said. */
function OwnPart({
  page,
  notice,
  refusal,
  visitor,
}: Pick<FilmViewProps, 'page' | 'notice' | 'refusal'> & { visitor: boolean }) {
  if (page.viewer)
    return (
      <ViewerPart
        page={page}
        viewer={page.viewer}
        notice={notice}
        refusal={refusal}
      />
    )
  if (visitor)
    return <FilmSignIn back={titlePath(page.id, page.kind)} kind={page.kind} />
  return <FilmActionStatus notice={notice} refusal={refusal} kind={page.kind} />
}

/** Her part: what she does most with the film, then what the app knows
 * she did with it. */
function ViewerPart({
  page,
  viewer,
  notice,
  refusal,
}: {
  page: FilmPage
  viewer: FilmPageViewer
  notice?: FilmNotice
  refusal?: FilmRefusal
}) {
  // On a show, her progress says what she watched, beside the seasons.
  const facts = viewerFacts(
    page.kind === 'show' ? { ...viewer, seen: null } : viewer,
  )
  return (
    <section
      aria-label={page.kind === 'show' ? FILM_PAGE.youShow : FILM_PAGE.you}
      className="flex flex-col gap-5"
    >
      <FilmActions
        film={page.id}
        viewer={viewer}
        kind={page.kind}
        notice={notice}
        status={
          <FilmActionStatus
            notice={notice}
            refusal={refusal}
            kind={page.kind}
          />
        }
      />
      {facts.length > 0 && (
        <ul className="flex flex-col gap-1.5 text-body-m">
          {facts.map((fact) => (
            <li key={fact} className="flex gap-2">
              <span
                aria-hidden="true"
                className="mt-[0.6em] size-1.5 shrink-0 rounded-full bg-line-strong"
              />
              {fact}
            </li>
          ))}
        </ul>
      )}
      <Reviews statements={viewer.statements} />
    </section>
  )
}

/** Her Já visto (her Nota is over the scale), watchlist, Vetos, Declarados and Letterboxd
 * tags, as lines; her reviews are `Reviews`. */
function viewerFacts(viewer: FilmPageViewer): string[] {
  // The Declarado under her Nota is said there, with Editar (#1542).
  const under = viewer.rating ? declaredOf(viewer) : null
  const tags = viewer.statements
    .filter((s) => s.kind === 'tag')
    .map((s) => s.text)
  // Her Nota and its day are the scale's name, over it (#1087).
  const seen = viewer.rating
    ? []
    : viewer.seen
      ? [FILM_PAGE.seen(shortDate(viewer.seen.date))]
      : []
  return [
    ...seen,
    ...(viewer.watchlist
      ? [
          FILM_PAGE.watchlist(
            ownSourceText(viewer.watchlist.source) ?? viewer.watchlist.source,
          ),
        ]
      : []),
    ...viewer.vetoes.map((v) => FILM_PAGE.veto(v.text, v.target)),
    ...viewer.statements
      .filter((s) => s.kind === 'said' && s.id !== under?.id)
      .map((s) => FILM_PAGE.statement(s.text)),
    ...(tags.length > 0 ? [FILM_PAGE.tags([...new Set(tags)])] : []),
  ]
}

/** Her reviews from the Letterboxd, each as her own text, without quotes
 * around it (#930). */
function Reviews({ statements }: { statements: FilmPageViewer['statements'] }) {
  const reviews = statements.filter((s) => s.kind === 'review')
  if (reviews.length === 0) return null
  return (
    <section aria-label={FILM_PAGE.review} className="flex flex-col gap-2">
      <h2 className="text-title-s">{FILM_PAGE.review}</h2>
      {reviews.map((review) => (
        <blockquote
          key={review.id}
          className="max-w-[65ch] rounded-md bg-sunken px-3.5 py-3 text-body-m whitespace-pre-line text-pretty"
        >
          {review.text}
        </blockquote>
      ))}
    </section>
  )
}

/** "Por que pode ser para você" only while it reads as that, on a film she
 * has not seen and whose lines are all for it (#930): over a line that
 * weighs against, it is "O que o filmes sabe" (#1348). */
const whyTitle = (viewer: FilmPageViewer) =>
  viewer.seen || viewer.rating || viewer.lines.some((line) => line.against)
    ? FILM_PAGE.whyNeutral
    : FILM_PAGE.why

/** How many lines show before the fold (#1086): the strongest. */
const SHOWN_LINES = 5

function Line({ line }: { line: FilmPageViewer['lines'][number] }) {
  return (
    <EvidenceLine
      strength={line.strength}
      against={line.against}
      source={ownSourceText(line.source)}
      details={line.details}
      sourceText={ownSourceText}
    >
      {line.text}
    </EvidenceLine>
  )
}

const lineKey = (line: FilmPageViewer['lines'][number]) =>
  `${line.text}:${line.source ?? ''}`

/** "Por que": her Nota prevista with how many back it, and every
 * Evidência line, or "sem fato". The strongest 5 show; the rest fold behind
 * "Mais N motivos", a `<details>` that opens without JavaScript (#1086):
 * every line is still there, as "Página do filme" (#472) asks. */
function WhyLines({ viewer }: { viewer: FilmPageViewer }) {
  const id = useId()
  const { lines } = viewer
  const title = whyTitle(viewer)
  const shown = lines.slice(0, SHOWN_LINES)
  const folded = lines.slice(SHOWN_LINES)
  return (
    <section
      id={SECTION_IDS.why}
      aria-labelledby={id}
      className={`flex flex-col gap-3 ${SECTION_SCROLL}`}
    >
      <div className="flex flex-col gap-1">
        <h2 id={id} className="text-title-m">
          {title}
        </h2>
        {viewer.predicted && (
          <p className="text-caption text-fg-2">
            {FILM_PAGE.predicted(
              viewer.predicted.text,
              viewer.predicted.raters,
            )}
          </p>
        )}
      </div>
      {lines.length === 0 ? (
        <p className="text-body-m text-fg-2">{FILM_PAGE.withoutFact}</p>
      ) : (
        <EvidenceKey />
      )}
      {lines.length > 0 && (
        <ul aria-label={title} className="flex flex-col gap-3">
          {shown.map((line) => (
            <Line key={lineKey(line)} line={line} />
          ))}
        </ul>
      )}
      {folded.length > 0 && (
        <details className="group flex flex-col">
          <summary className="flex min-h-touch cursor-pointer list-none items-center gap-sm text-control-s text-fg select-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink [&::-webkit-details-marker]:hidden">
            <span
              aria-hidden
              className="inline-block transition-transform group-open:rotate-90 motion-reduce:transition-none"
            >
              ›
            </span>
            {FILM_PAGE.moreLines(folded.length)}
          </summary>
          <ul
            aria-label={FILM_PAGE.moreLines(folded.length)}
            className="mt-3 flex flex-col gap-3"
          >
            {folded.map((line) => (
              <Line key={lineKey(line)} line={line} />
            ))}
          </ul>
        </details>
      )}
    </section>
  )
}

/** A series of films in release order, this one marked as the current. */
function SeriesList({ series }: { series: FilmPage['series'][number] }) {
  const id = useId()
  return (
    <section aria-labelledby={id} className="flex flex-col gap-2">
      <h2 id={id} className="text-title-m">
        {FILM_PAGE.series(series.name)}
      </h2>
      <ol className="flex flex-col">
        {series.films.map((film, n) => {
          const label = `${film.title}${film.year ? ` (${film.year})` : ''}`
          return (
            <li
              key={film.id}
              className="flex min-h-11 items-center gap-3 border-b border-line last:border-b-0"
            >
              <span className="w-5 shrink-0 text-caption text-fg-2 tabular-nums">
                {n + 1}
              </span>
              {film.current ? (
                <span aria-current="page" className="text-control-m">
                  {label}
                </span>
              ) : (
                <a
                  href={titlePath(film.id, 'film')}
                  className="flex min-h-11 flex-1 items-center text-body-m text-fg underline decoration-line-strong underline-offset-4 hover:decoration-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink"
                >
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
  const id = useId()
  if (lines.length === 0) return null
  return (
    <section aria-labelledby={id} className="flex flex-col gap-2">
      <h2 id={id} className="text-title-m">
        {heading}
      </h2>
      <ul className="flex flex-col gap-1 text-body-m">
        {lines.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
    </section>
  )
}

/** The page while it loads (#990): its head, the first button, the
 * one-tap actions' rows, the Nota's ten cells and a section, in their
 * sizes, so nothing jumps when the film lands. */
export function FilmViewSkeleton() {
  return (
    <div aria-busy="true" className="flex flex-col gap-8 font-ui">
      <p className="sr-only" role="status">
        {FILM_PAGE.loading}
      </p>
      <FilmHeaderSkeleton />
      <div aria-hidden="true" className="@container flex flex-col gap-3">
        <Skeleton className="h-11 rounded-md" />
        <Skeleton className="h-11 rounded-md" />
        <Skeleton className="h-11 rounded-md" />
        <SkeletonText width="5rem" className="mt-2 text-title-s" />
        <div className="grid grid-cols-5 gap-1.5 @min-[32rem]:grid-cols-10">
          {Array.from({ length: 10 }, (_, n) => (
            <Skeleton key={n} className="h-11 rounded-md" />
          ))}
        </div>
      </div>
      <div aria-hidden="true">
        <SkeletonText width="40%" className="text-title-m" />
        <SkeletonText width="100%" className="mt-3 text-body-m" />
        <SkeletonText width="85%" className="text-body-m" />
      </div>
    </div>
  )
}
