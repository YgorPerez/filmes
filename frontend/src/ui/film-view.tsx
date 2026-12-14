import { AppLink } from './ds/button'
import { signInPath } from '#/content/login-back'
import { buttonClass } from './ds/button-class'
import {
  FILM_PAGE,
  SECTION_IDS,
  type FilmSection,
  SECTION_SCROLL,
  fichaOf,
  sectionsOf,
} from './film-sections'
import { useHydrated } from './mutation-submit'
import { ShareButton } from './share-button'
import type {
  WatchProviders,
  FilmPage,
  FilmPageViewer,
  FriendsWatched as FriendsWatchedData,
  RelatedFilm,
} from '@filmes/engine'
import {
  useId,
  type ReactNode,
  createContext,
  useContext,
  useEffect,
  useState,
  type MouseEvent,
} from 'react'
import { dayAndMonth, shortDate } from './dates'
import { ServiceLogo } from './watch-providers'
import { WATCH, providerGroups, type ProviderGroup } from './service-ids'
import type { FilmNotice, FilmRefusal } from '#/content/film-action'
import { titlePath } from '#/content/paths'
import type { ShowDone } from '#/content/show-progress'
import type { FilmSocial as FilmSocialData } from '#/platform/film-page'
import { FactsAgeRating } from './age-rating'
import { EvidenceKey, EvidenceLine } from './ds/evidence-line'
import { FilmHeader, FilmHeaderSkeleton } from './ds/film-header'
import { Skeleton, SkeletonText } from './ds/skeleton'
import { ownSourceText } from './source-text'
import { EloGroups } from './billboard-evidence'
import { declaredOf } from './film-declared'
import { FilmActions, FilmActionStatus, FilmLinks } from './film-actions'
import { FilmSocial, FriendsWatched } from './film-social'
import { FilmViewDetails } from './film-details'
import { ShowSeasons } from './show-progress'
import { QueryClientContext, useQuery } from '@tanstack/react-query'
import { useRouter } from '@tanstack/react-router'
import { EmptyState } from './ds/empty-state'
import { Sheet } from './ds/sheet'
import { answerOf, filmViewQuery, type FilmViewData } from './film-view-query'
import { stampPoster } from './gallery-query'
import { PostAnswers } from './post-form'
import { nameClicks, takeSheet } from './film-sheet-back'

// What the film's page has that the Galeria's sheet does not (#1175):
// under the title, the shortcuts to its sections and the share button;
// and, for whoever opens it without a Conta, the way in where her own part
// would be. All of it works without the JavaScript: the shortcuts are
// anchors, the share button is then a field with the link, and each action
// is a link to `/entrar`, which comes back to the page.

const SHORTCUT =
  'inline-flex min-h-11 items-center rounded-sm px-2 text-control-s text-brand-ink no-underline underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink'

/** The link to select by hand, while there is no JavaScript to share or
 * copy it. */
function ShareField({ url }: { url: string }) {
  return (
    <label className="flex basis-full flex-col gap-1 text-caption text-fg-2">
      {FILM_PAGE.shareField}
      <input
        readOnly
        value={url}
        className="min-h-11 w-full rounded-md border border-line-strong bg-raised px-3 text-body-m text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink"
      />
    </label>
  )
}

/** Under the title: a shortcut to each section the page has, and
 * Compartilhar with the page's address (the system's sheet, or the copy
 * where the browser has none). */
function FilmShortcuts({
  sections,
  url,
  title,
}: {
  sections: readonly FilmSection[]
  /** The page's whole address. */
  url: string
  /** The film's title, which the share sheet says. */
  title: string
}) {
  const hydrated = useHydrated()
  return (
    <div className="-mt-4 flex flex-wrap items-start gap-x-2 gap-y-1">
      {sections.length > 0 && (
        <nav aria-label={FILM_PAGE.shortcuts}>
          <ul className="-ml-2 flex flex-wrap">
            {sections.map((section) => (
              <li key={section}>
                <AppLink href={`#${SECTION_IDS[section]}`} className={SHORTCUT}>
                  {FILM_PAGE.sections[section]}
                </AppLink>
              </li>
            ))}
          </ul>
        </nav>
      )}
      {hydrated ? (
        <div className="ml-auto">
          <ShareButton
            url={url}
            title={title}
            text={title}
            className={buttonClass({ variant: 'secondary' })}
          />
        </div>
      ) : (
        <ShareField url={url} />
      )}
    </div>
  )
}

/** Where her own part would be, for whoever has no Conta: Entrar, and
 * each thing an account does with the film, saying what it does; every one
 * leads to `/entrar` and back to this page (`back`, its path). */
function FilmSignIn({ back, kind }: { back: string; kind: 'film' | 'show' }) {
  const { signIn } = FILM_PAGE
  const href = signInPath(back)
  return (
    <section
      aria-label={kind === 'show' ? FILM_PAGE.youShow : FILM_PAGE.you}
      className="flex flex-col gap-4 rounded-lg border border-line bg-raised p-4"
    >
      <p className="max-w-[60ch] text-body-m text-pretty">
        {signIn.lead[kind]}
      </p>
      <AppLink
        href={href}
        className={buttonClass({ className: 'sm:self-start' })}
      >
        {signIn.enter}
      </AppLink>
      <ul className="grid gap-2 min-[560px]:grid-cols-3">
        {signIn.actions.map((action) => (
          <li key={action.label}>
            <AppLink
              href={href}
              className="flex h-full min-h-11 flex-col gap-0.5 rounded-md border border-line bg-canvas px-3 py-2.5 text-fg no-underline hover:border-line-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink"
            >
              <span className="text-control-m">{action.label}</span>
              <span className="text-caption text-pretty text-fg-2">
                {action.does[kind]}
              </span>
            </AppLink>
          </li>
        ))}
      </ul>
    </section>
  )
}

// "Onde assistir" on the film page (#990), in the design system: the
// services that offer the film in Brazil (#482, TMDB's watch providers,
// JustWatch's data), the kinds of offer side by side, each service by its logo
// with its name under it, so nobody has to know a logo; the link out to
// TMDB's watch page and "dados: JustWatch", which its terms ask for. TMDB
// knows the film with no offer in Brazil: one line says so. Beside the
// attribution, the day TMDB gave the offers (#1175), the cache's. No value
// (TMDB off or does not know it): nothing.

function FilmViewWatch({
  providers,
}: {
  /** null or absent: TMDB did not answer or does not know the film. */
  providers: WatchProviders | null | undefined
}) {
  const heading = useId()
  if (providers == null) return null
  const groups = providerGroups(providers)
  return (
    <section
      id={SECTION_IDS.watch}
      aria-labelledby={heading}
      className={`flex flex-col gap-3 ${SECTION_SCROLL}`}
    >
      <h2 id={heading} className="text-title-m">
        {WATCH.title}
      </h2>
      {groups.length === 0 ? (
        <p className="text-body-m text-fg-2">{WATCH.none}</p>
      ) : (
        <div className="flex flex-wrap gap-x-6 gap-y-3">
          {groups.map((group) => (
            <Offers key={group.key} group={group} />
          ))}
        </div>
      )}
      <p className="flex flex-wrap items-center gap-x-3 text-caption text-fg-2">
        {groups.length > 0 && providers.link !== null && (
          <AppLink
            href={providers.link}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-11 items-center text-control-s text-brand-ink underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink"
          >
            {WATCH.more}
            <span className="sr-only"> {WATCH.newTab}</span>
          </AppLink>
        )}
        <span>{WATCH.attribution}</span>
        <span>{WATCH.checked(dayAndMonth(providers.checkedOn))}</span>
      </p>
    </section>
  )
}

function Offers({ group }: { group: ProviderGroup }) {
  const label = useId()
  return (
    <div className="flex flex-col gap-1.5">
      <p id={label} className="text-caption text-fg-2">
        {group.label}
      </p>
      <ul aria-labelledby={label} className="flex flex-wrap gap-3">
        {group.offers.map((offer) => (
          <li
            key={offer.id}
            className="flex w-16 shrink-0 flex-col items-center gap-1 text-center"
          >
            <ServiceLogo
              name={offer.name}
              logo={offer.logo}
              className="size-12 rounded-md"
            />
            <span className="line-clamp-2 text-caption text-fg">
              {offer.name}
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}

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
  /** Opened from a vote's card (#1648): its address, her first button. */
  vote?: string | null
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
  predictedConfidence: page.viewer?.predicted?.confidence ?? null,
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
  vote = null,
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
            vote={vote}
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
            <RelatedFilms
              key={series.id}
              heading={FILM_PAGE.series(series.name)}
              films={series.films}
            />
          ))}
          {page.tmdbCollection && (
            <RelatedFilms
              heading={FILM_PAGE.tmdbCollection(page.tmdbCollection.name)}
              films={page.tmdbCollection.films}
            />
          )}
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
  vote,
}: Pick<FilmViewProps, 'page' | 'notice' | 'refusal'> & {
  visitor: boolean
  vote: string | null
}) {
  if (page.viewer)
    return (
      <ViewerPart
        page={page}
        viewer={page.viewer}
        notice={notice}
        refusal={refusal}
        vote={vote}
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
  vote,
}: {
  page: FilmPage
  viewer: FilmPageViewer
  notice?: FilmNotice
  refusal?: FilmRefusal
  vote: string | null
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
        vote={vote}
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
 * Evidência line, or "sem fato", grouped by elo (#1591): the lines through
 * no elo first, then "Elenco · 2" and the others, each folding its rest in
 * a `<details>` that opens without JavaScript (#1086): every line is still
 * there, as "Página do filme" (#472) asks. */
function WhyLines({ viewer }: { viewer: FilmPageViewer }) {
  const id = useId()
  const { lines } = viewer
  const title = whyTitle(viewer)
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
              viewer.predicted.confidence,
            )}
          </p>
        )}
      </div>
      {lines.length === 0 ? (
        <p className="text-body-m text-fg-2">{FILM_PAGE.withoutFact}</p>
      ) : (
        <>
          <EvidenceKey />
          <EloGroups
            lines={lines}
            label={title}
            render={(line) => <Line key={lineKey(line)} line={line} />}
          />
        </>
      )}
    </section>
  )
}

/** The films of a series or a TMDB collection, in release order. */
function RelatedFilms({
  heading,
  films,
}: {
  heading: string
  films: ReadonlyArray<RelatedFilm & { readonly current?: boolean }>
}) {
  const id = useId()
  return (
    <section aria-labelledby={id} className="flex flex-col gap-2">
      <h2 id={id} className="text-title-m">
        {heading}
      </h2>
      <ol className="flex flex-col">
        {films.map((film, n) => {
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
                <AppLink
                  href={titlePath(film.id, 'film')}
                  className="flex min-h-11 flex-1 items-center text-body-m text-fg underline decoration-line-strong underline-offset-4 hover:decoration-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink"
                >
                  {label}
                </AppLink>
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

// The Galeria's film sheet (#990): a tap on a poster opens the film's page
// over the grid, the same `FilmView` as `/filme/<id>`, in the design
// system's `tall` sheet (85% of a phone's screen; a panel on the right
// from 900px, the grid in view; #1342). While it reads, the page's skeleton. Its actions post
// as on the page, and an answer that comes back to the film's page stays
// in the sheet: the sheet reads the film again and says what was done.
// An answer that goes elsewhere (the Diário, a new Sessão) goes there.
// The film's own page, read ahead when "Abrir página" came into view
// (`client-links.ts`), is read again after each answer, so it opens with
// what the sheet just did (#1039).
// A name in it leads to `/nome/<QID>`, and Back opens the sheet again on
// the same film (#1534, `film-sheet-back.ts`).
// Without the JavaScript the poster is a link to the page.

type After = Pick<FilmViewProps, 'notice' | 'refusal' | 'done'>

type FilmSheetState =
  | { status: 'loading' }
  | { status: 'failed' }
  | { status: 'ready'; data: FilmViewData }

/** The sheet over the Galeria, as `state` has the film. */
export function FilmViewSheet({
  id,
  kind = 'film',
  open,
  onClose,
  state,
  after = {},
}: {
  id: string
  kind?: 'film' | 'show'
  open: boolean
  onClose: () => void
  state: FilmSheetState
  /** What the last action did. */
  after?: After
}) {
  const page = state.status === 'ready' ? state.data.page : null
  const shown = page !== null && page !== 'unknown' ? page.kind : kind
  return (
    <Sheet
      open={open}
      onClose={onClose}
      size="tall"
      title={FILM_PAGE.sheetTitle[shown]}
      action={
        <AppLink
          href={titlePath(id, shown)}
          className={buttonClass({ variant: 'quiet', className: 'mr-1' })}
        >
          {FILM_PAGE.openPage}
        </AppLink>
      }
    >
      <div ref={nameClicks(() => ({ film: id }))}>
        <SheetContent state={state} after={after} />
      </div>
    </Sheet>
  )
}

/** What the sheet holds: the film, the skeleton while it comes, or why
 * there is none. */
function SheetContent({
  state,
  after,
}: {
  state: FilmSheetState
  after: After
}) {
  if (state.status === 'loading') return <FilmViewSkeleton />
  const page = state.status === 'ready' ? state.data.page : null
  if (page === null || page === 'unknown' || state.status !== 'ready')
    return <NoFilm unknown={page === 'unknown'} />
  return (
    <FilmView
      page={page}
      friends={state.data.friends}
      providers={state.data.providers}
      social={state.data.social}
      heading="h2"
      {...after}
    />
  )
}

/** The film the Catálogo does not know, or that could not be read. */
export function NoFilm({ unknown }: { unknown: boolean }) {
  return (
    <EmptyState
      icon={unknown ? 'film' : 'alert'}
      title={unknown ? FILM_PAGE.unknown.title : FILM_PAGE.unavailableTitle}
    >
      {unknown ? FILM_PAGE.unknown.lead : FILM_PAGE.unavailable}
    </EmptyState>
  )
}

/** The routes of a title's own page, whose read-ahead an action in the
 * sheet makes old. */
const TITLE_ROUTES: ReadonlySet<string> = new Set(['/filme/$id/', '/serie/$id'])

/** What an action in a film's sheet does with its answer: one that comes
 * back to the film stays in the sheet (`after`), which reads the film
 * again, and so does the film's own page when it opens next; the poster
 * under the sheet says what she just did (#1695). */
export function useFilmAnswer(id: string) {
  // Neither in a story or a test that renders the sheet alone.
  const client = useContext(QueryClientContext)
  // None in a story or a test that renders the sheet alone.
  const router = useRouter({ warn: false }) as
    | ReturnType<typeof useRouter>
    | undefined
  const [after, setAfter] = useState<After>({})
  const onAnswer = (to: string) => {
    const answer = answerOf(to, id)
    if (answer === null) return false
    setAfter(answer)
    void client?.invalidateQueries({ queryKey: filmViewQuery(id).queryKey })
    if (client) void stampPoster(client, id)
    void router?.invalidate({
      filter: (match) =>
        TITLE_ROUTES.has(match.routeId) &&
        (match.params as { id?: string }).id === id,
    })
    return true
  }
  return { after, onAnswer }
}

/** The sheet of film `id`, read by its query; an action's answer that
 * comes back to the film stays here. */
function GalleryFilmSheet({
  id,
  kind,
  onClose,
}: {
  id: string
  kind?: 'film' | 'show'
  onClose: () => void
}) {
  const query = useQuery(filmViewQuery(id))
  const { after, onAnswer } = useFilmAnswer(id)
  const state: FilmSheetState = query.isPending
    ? { status: 'loading' }
    : query.isError
      ? { status: 'failed' }
      : { status: 'ready', data: query.data }
  return (
    <PostAnswers onAnswer={onAnswer}>
      <FilmViewSheet
        id={id}
        kind={kind}
        open
        onClose={onClose}
        state={state}
        after={after}
      />
    </PostAnswers>
  )
}

/** Opens a film's sheet over the screen; null where no sheet is set up. */
const OpenFilm = createContext<((id: string) => void) | null>(null)

/** The `onClick` of a link to a film's page (#990): where a sheet is set
 * up, a plain click opens it in place of the page; a click that asks for
 * a new tab or window (a modifier key, the middle button) is the link's. */
export function useFilmLinkClick(id: string) {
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
export function FilmSheetHost({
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
        <GalleryFilmSheet
          key={film}
          id={film}
          kind={kind}
          onClose={() => setFilm(null)}
        />
      )}
    </OpenFilm.Provider>
  )
}
