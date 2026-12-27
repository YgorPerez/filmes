import { initialsOf } from '@filmes/finder/words'
import { facetHref, type FacetKind } from '@filmes/finder/facet-page'
import { personHref } from './ficha-words'
import { firstNames, moreNames } from '@filmes/finder/title-page'
import { hasFicha } from './ficha-words'
import { SECTION_IDS } from './film-sections'
import type {
  FilmPage,
  FilmDetails as Details,
  ClassIndRating,
  ContentNotes,
  ContentNote,
  DetailEntity,
  FilmCrew,
  CastMember,
} from '@filmes/engine'
import {
  ageRatingLabel,
  foreignRatingPrefix,
  foreignRating,
  ratingCountry,
  CREW_ROLES,
  FILM_DETAILS,
} from './ficha-words'
import type { LoadContentNotes } from './film-loaders'
import { Chip } from './ds/chip'
import { FoldRow } from './ds/fold-row'
import { AppLink, PendingLine } from './ds/button'
import { useState, type ReactNode, useId } from 'react'
import {
  CarouselItem,
  Carousel,
  CarouselPrevious,
  CarouselNext,
  CarouselContent,
} from './shadcn/carousel'

type Rated = Pick<Details, 'ageRating' | 'convertedRating'>

/** The badge a Ficha shows: ClassInd's, else another country's converted
 * (#1222); null with neither. */
const fichaRating = (details: Rated): ClassIndRating | null =>
  details.ageRating ?? details.convertedRating?.rating ?? null

// The ClassInd badge (#561): L, 10, 12, 14, 16 or 18 on the square of the official colour, the same in both themes
// (The Same Objects Rule). The colour never speaks alone: the age is written on it, and the screen reader hears it in
// words. The figure is 19px bold, large text, so each ink keeps 3:1 or more on its official colour; the 18's black
// gets the case's edge, which only shows in dark.

const FACES: Readonly<Record<ClassIndRating, string>> = {
  L: 'bg-classind-l text-on-classind-light',
  '10': 'bg-classind-10 text-on-classind',
  '12': 'bg-classind-12 text-on-classind-light',
  '14': 'bg-classind-14 text-on-classind-light',
  '16': 'bg-classind-16 text-on-classind',
  '18': 'bg-classind-18 text-on-classind border border-line-strong',
}

export function AgeRating({ rating }: { rating: ClassIndRating }) {
  return (
    <span
      role="img"
      aria-label={ageRatingLabel(rating)}
      className={`inline-flex size-7 shrink-0 items-center justify-center rounded-xs text-title-m leading-none tabular-nums ${FACES[rating]}`}
    >
      <span aria-hidden="true">{rating}</span>
    </span>
  )
}

/** A film's rating, beside its facts (the header, a card's chips) and in
 * the Ficha: the seal only for a Brazilian rating (ClassInd, or TMDB's
 * for Brazil), since the seal says ClassInd; another country's converted
 * one is plain words with its country, "12 (Alemanha)" (#1369, #1422). */
export function FactsAgeRating({ details }: { details: Rated }) {
  if (details.ageRating !== null)
    return <AgeRating rating={details.ageRating} />
  const converted = details.convertedRating
  if (!converted) return null
  return (
    <span className="whitespace-nowrap">
      <span className="sr-only">{foreignRatingPrefix}</span>
      {foreignRating(converted.rating, ratingCountry(converted.from))}
    </span>
  )
}

/** The rating among a film's chips (the Link da Sessão's rows): the seal
 * for a Brazilian rating, another country's in words on a chip of the
 * same size as its neighbours (#1413), where the bare text stood taller
 * than the chips beside it. */
export function ChipAgeRating({ details }: { details: Rated }) {
  if (details.ageRating !== null)
    return <AgeRating rating={details.ageRating} />
  const converted = details.convertedRating
  if (!converted) return null
  return (
    <span className="inline-flex">
      <span className="sr-only">{foreignRatingPrefix}</span>
      <Chip>
        {foreignRating(converted.rating, ratingCountry(converted.from))}
      </Chip>
    </span>
  )
}

const CONTENT_NOTES = {
  /** The section's fold, which loads them when it opens. */
  title: 'Notas de conteúdo',
  has: 'Contém',
  hasNot: 'Não tem',
  hasNotFold: (count: number) => `Não tem (${count})`,
  votes: (yes: number, no: number) => `${yes} sim, ${no} não`,
  loading: 'Carregando…',
  failed: 'Não deu para carregar as notas de conteúdo.',
  /** When Does the Dog Die has the film, but no clear theme. */
  nothingClear: 'Nenhum tema com votos que bastem no Does the Dog Die.',
} as const

// A film's Notas de conteúdo (#639), from Does the Dog Die: what it has, what it has not behind a fold, the unclear
// themes left out, and the site's credit as it came. The topic is quoted as the site wrote it, next to the Portuguese
// label. Catalog facts only: no one's taste. `ContentNotesSection` loads them when it first opens (a network source).

/** The yes and the no themes; nothing at all when every one is unclear. */
function ContentNotesList({ notes }: { notes: ContentNotes }) {
  const has = notes.notes.filter((note) => note.state === 'yes')
  const hasNot = notes.notes.filter((note) => note.state === 'no')
  if (has.length === 0 && hasNot.length === 0) return null
  return (
    <div className="flex flex-col gap-2">
      {has.length > 0 && (
        <>
          <p className="text-overline text-fg-2 uppercase">
            {CONTENT_NOTES.has}
          </p>
          <NoteItems notes={has} name={CONTENT_NOTES.has} />
        </>
      )}
      {hasNot.length > 0 && (
        <FoldRow summary={CONTENT_NOTES.hasNotFold(hasNot.length)}>
          <NoteItems notes={hasNot} name={CONTENT_NOTES.hasNot} />
        </FoldRow>
      )}
      {notes.source && (
        <p className="text-caption text-fg-2">
          <AppLink
            href="https://www.doesthedogdie.com"
            target="_blank"
            rel="noopener noreferrer"
            lang="en"
            className="underline"
          >
            {notes.source.attribution}
          </AppLink>
        </p>
      )}
    </div>
  )
}

function NoteItems({
  notes,
  name,
}: {
  notes: readonly ContentNote[]
  name: string
}) {
  return (
    <ul aria-label={name} className="flex flex-col gap-1.5">
      {notes.map((note) => (
        <li key={note.label} className="text-body-m">
          {note.label}{' '}
          <span lang="en" className="text-fg-2">
            “{note.topic}”
          </span>{' '}
          <span className="text-caption text-fg-2">
            · {CONTENT_NOTES.votes(note.yes, note.no)}
          </span>
        </li>
      ))}
    </ul>
  )
}

type Loaded =
  | { state: 'idle' | 'loading' | 'failed' }
  | { state: 'done'; notes: ContentNotes }

/** The fold "Notas de conteúdo": loads the film's notes when it first
 * opens, then keeps them. */
export function ContentNotesSection({
  film,
  load,
}: {
  film: string
  load: LoadContentNotes
}) {
  const [loaded, setLoaded] = useState<Loaded>({ state: 'idle' })
  const open = () => {
    if (loaded.state !== 'idle' && loaded.state !== 'failed') return
    setLoaded({ state: 'loading' })
    load(film).then(
      (notes) =>
        setLoaded(notes ? { state: 'done', notes } : { state: 'failed' }),
      () => setLoaded({ state: 'failed' }),
    )
  }
  return (
    <FoldRow summary={CONTENT_NOTES.title} onOpen={open}>
      <SectionBody loaded={loaded} />
    </FoldRow>
  )
}

function SectionBody({ loaded }: { loaded: Loaded }) {
  if (loaded.state === 'done') {
    const { notes } = loaded
    const clear = notes.notes.some((note) => note.state !== 'unclear')
    if (clear) return <ContentNotesList notes={notes} />
    return (
      <p className="text-caption text-fg-2">
        {notes.line ?? notes.warnings[0] ?? CONTENT_NOTES.nothingClear}
      </p>
    )
  }
  return (
    <p role="status" className="text-caption text-fg-2">
      {loaded.state === 'failed' ? (
        CONTENT_NOTES.failed
      ) : (
        <PendingLine label={CONTENT_NOTES.loading} />
      )}
    </p>
  )
}

// The Ficha técnica (#561): what the Catalog knows of a film beyond its card, from the engine's `filmDetails` (#558).
// A row only for what is known, never "desconhecido"; a film with nothing known shows nothing. Each person links to
// her page (`/nome/<QID>`), and each country, original language and studio to its own (#3817), also when only TMDB knows
// it (#3819), but for a country or a language, which it gives no page; distributors are plain words. The cast is a row of round photos, the initials where there is none, with the character below. Tags are quiet chips, outlined and
// without a dot, so a tag never reads as a genre.
//
// Two densities: `full` for the film page and the film sheet; `compact` for the Cartaz's card, one line of country ·
// language · the top 3 of the cast, and the rest behind the "Ficha técnica" fold (open, with no fold, when the card's
// own "Mais sobre" fold holds it, #1039). The card has its own duration chip and ClassInd badge, so the compact form
// leaves them out.

type Density = 'full' | 'compact'

interface Row {
  readonly label: string
  readonly content: ReactNode
}

// A name in a line of text: its hit area 44px tall but invisible (`tap-target`), so names that wrap sit at the text's
// own line height, not 44px apart (#1422).
const PAGE_LINK =
  'tap-target text-fg underline decoration-line-strong underline-offset-4 hover:decoration-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink'

// A name in a line of text: its drawn box 24px tall at least (#970, WCAG 2.2 target size), its hit area 44px
// (`tap-target`).
const PERSON_LINK =
  'tap-target inline-block min-h-6 leading-6 text-fg underline decoration-line underline-offset-3 hover:decoration-fg'

const names = (list: ReadonlyArray<{ readonly name: string }>) =>
  list.map(({ name }) => name).join(', ')

/** Names, each a link to its page (`hrefOf`; a person's) when it has an id. The comma stays
 * with the name before it (#1239): the link is an inline-block, and a
 * comma after one could start the next line. The name inside the link
 * still wraps, so a long one keeps to the column. */
function LinkedNames({
  list,
  page,
  hrefOf = personHref,
}: {
  page: boolean
  list: ReadonlyArray<DetailEntity>
  hrefOf?: (id: string) => string
}) {
  return list.map((person, index) => (
    <span key={person.id || person.name}>
      <span className={page || person.id ? 'whitespace-nowrap' : undefined}>
        {person.id ? (
          <AppLink
            href={hrefOf(person.id)}
            className={page ? PAGE_LINK : `${PERSON_LINK} whitespace-normal`}
          >
            {person.name}
          </AppLink>
        ) : (
          person.name
        )}
        {index < list.length - 1 && ','}
      </span>
      {index < list.length - 1 && ' '}
    </span>
  ))
}

/** The label for one or for many, as the list needs. */
const counted = (
  [one, many]: readonly [string, string],
  list: ReadonlyArray<unknown>,
) => (list.length > 1 ? many : one)

const wordsRow = (
  label: readonly [string, string],
  list: ReadonlyArray<DetailEntity>,
): Row[] =>
  list.length > 0 ? [{ label: counted(label, list), content: names(list) }] : []

/** The countries, the languages or the studios, each a link to its page
 * (#3817). */
const facetRow = (
  kind: FacetKind,
  label: readonly [string, string],
  list: ReadonlyArray<DetailEntity>,
  page: boolean,
): Row[] =>
  list.length > 0
    ? [
        {
          label: counted(label, list),
          content: (
            <LinkedNames
              list={list}
              page={page}
              hrefOf={(id) => facetHref({ kind, id })}
            />
          ),
        },
      ]
    : []

const crewRows = (crew: FilmCrew, page: boolean): Row[] =>
  CREW_ROLES.flatMap((role) =>
    crew[role].length > 0
      ? [
          {
            label: FILM_DETAILS.crew[role],
            content: page ? (
              <FewPeople role={FILM_DETAILS.crew[role]} list={crew[role]} />
            ) : (
              <LinkedNames page={false} list={crew[role]} />
            ),
          },
        ]
      : [],
  )

/** The facts of a film, the cast and tags apart. The compact form leaves
 * out what its line and the card already say. */
function rowsOf(details: Details, density: Density | 'page'): Row[] {
  const full = density !== 'compact'
  const page = density === 'page'
  const { countries, originalLanguages, studios } = details
  return [
    ...(full && details.runtime
      ? [{ label: FILM_DETAILS.runtime, content: details.runtime }]
      : []),
    ...(full && fichaRating(details)
      ? [
          {
            label: FILM_DETAILS.ageRating,
            content: <FactsAgeRating details={details} />,
          },
        ]
      : []),
    ...(full
      ? facetRow('country', FILM_DETAILS.countries, countries, page)
      : []),
    ...(full
      ? facetRow('language', FILM_DETAILS.languages, originalLanguages, page)
      : []),
    ...crewRows(details.crew, page),
    ...facetRow('studio', FILM_DETAILS.studios, studios, page),
    ...wordsRow(FILM_DETAILS.distributors, details.distributors),
  ]
}

function Facts({ rows }: { rows: Row[] }) {
  if (rows.length === 0) return null
  return (
    <dl className="grid grid-cols-[minmax(0,7.5rem)_1fr] gap-x-3 gap-y-2 text-caption">
      {rows.map(({ label, content }) => (
        <div key={label} className="contents">
          <dt className="text-caption font-bold text-fg-2">{label}</dt>
          <dd className="min-w-0 break-words text-fg">{content}</dd>
        </div>
      ))}
    </dl>
  )
}

export function Face({
  member,
}: {
  member: Pick<CastMember, 'name' | 'photo'>
}) {
  const ring = 'size-14 shrink-0 rounded-full border border-line'
  return member.photo ? (
    <img
      src={member.photo}
      alt=""
      width={56}
      height={56}
      decoding="async"
      loading="lazy"
      className={`${ring} bg-sunken object-cover`}
    />
  ) : (
    <span
      aria-hidden="true"
      className={`${ring} inline-flex items-center justify-center bg-sunken text-title-s text-fg-2`}
    >
      {initialsOf(member.name)}
    </span>
  )
}

function CastItem({ member }: { member: CastMember }) {
  const body = (
    <>
      <Face member={member} />
      <span className="text-caption font-bold break-words text-fg">
        {member.name}
      </span>
    </>
  )
  return (
    <CarouselItem className="w-22">
      <div className="flex flex-col items-center gap-1 text-center">
        {member.id ? (
          <AppLink
            href={personHref(member.id)}
            className="flex flex-col items-center gap-1 rounded-xs hover:underline"
          >
            {body}
          </AppLink>
        ) : (
          body
        )}
        {member.character && (
          <span className="text-caption break-words text-fg-2">
            {member.character}
          </span>
        )}
      </div>
    </CarouselItem>
  )
}

/** The cast, a row that scrolls sideways, that a mouse drags or pages
 * with the arrows (#1337). In the compact form, inside a card whose title
 * is an h3, its label is no heading (#572). */
function Cast({
  cast,
  density,
}: {
  cast: ReadonlyArray<CastMember>
  density: Density
}) {
  const heading = useId()
  if (cast.length === 0) return null
  const Heading = density === 'full' ? 'h3' : 'p'
  return (
    <Carousel>
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between gap-2.5">
          <Heading id={heading} className="text-caption font-bold text-fg-2">
            {FILM_DETAILS.cast}
          </Heading>
          <div className="flex gap-1">
            <CarouselPrevious />
            <CarouselNext />
          </div>
        </div>
        <CarouselContent aria-labelledby={heading} variant="compact">
          {cast.map((member) => (
            <CastItem key={member.id || member.name} member={member} />
          ))}
        </CarouselContent>
      </div>
    </Carousel>
  )
}

function Tags({ tags }: { tags: Details['tags'] }) {
  if (tags.length === 0) return null
  return (
    <ul aria-label={FILM_DETAILS.tags} className="flex flex-wrap gap-1.5">
      {tags.map(({ label }) => (
        <li
          key={label}
          className="rounded-full border border-line px-2.25 py-1.25 text-caption text-fg-2"
        >
          {label}
        </li>
      ))}
    </ul>
  )
}

/** The rows, the cast and the tags, or null when there is none. */
function body(details: Details, density: Density): ReactNode {
  const rows = rowsOf(details, density)
  if (
    rows.length === 0 &&
    details.cast.length === 0 &&
    details.tags.length === 0
  )
    return null
  return (
    <>
      <Facts rows={rows} />
      <Cast cast={details.cast} density={density} />
      <Tags tags={details.tags} />
    </>
  )
}

/** "Brasil · português · Ana, Bruno, Celso", or "" when none is known. */
const compactLine = (details: Details) =>
  [
    names(details.countries),
    names(details.originalLanguages),
    names(details.cast.slice(0, 3)),
  ]
    .filter(Boolean)
    .join(' · ')

function Compact({
  details,
  unfolded,
}: {
  details: Details
  unfolded: boolean
}) {
  const line = compactLine(details)
  const rest = body(details, 'compact')
  if (!line && !rest) return null
  if (unfolded)
    return (
      <div className="flex flex-col gap-2.5">
        {line && <p className="text-caption break-words text-fg-2">{line}</p>}
        {rest}
      </div>
    )
  return (
    <div className="flex flex-col gap-1">
      {line && <p className="text-caption break-words text-fg-2">{line}</p>}
      {rest && (
        <FoldRow summary={FILM_DETAILS.heading} rule={Boolean(line)}>
          {rest}
        </FoldRow>
      )}
    </div>
  )
}

function Full({ details }: { details: Details }) {
  const heading = useId()
  const content = body(details, 'full')
  if (!content) return null
  return (
    <section aria-labelledby={heading} className="flex flex-col gap-3">
      <h2 id={heading} className="text-title-s">
        {FILM_DETAILS.heading}
      </h2>
      {content}
    </section>
  )
}

export function FilmDetails({
  details,
  density = 'full',
  unfolded = false,
}: {
  details: Details
  density?: Density
  /** The compact form with no fold of its own: it is already inside one
   * (the Cartaz card's "Mais sobre", #1039). */
  unfolded?: boolean
}) {
  return density === 'compact' ? (
    <Compact details={details} unfolded={unfolded} />
  ) : (
    <Full details={details} />
  )
}

/** Who did a role on the title page: three names, and the others on a tap,
 * since a series has the directors of all its episodes (#2975). */
function FewPeople({
  role,
  list,
}: {
  role: string
  list: ReadonlyArray<DetailEntity>
}) {
  const [all, show] = useState(false)
  const { shown, more } = firstNames(list)
  return (
    <>
      <LinkedNames page list={all ? list : shown} />
      {more > 0 && !all && (
        <>
          {' '}
          <button
            type="button"
            aria-label={`${role}: ${moreNames(more)}`}
            className="tap-target cursor-pointer text-brand-ink underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink"
            onClick={() => show(true)}
          >
            {moreNames(more)}
          </button>
        </>
      )}
    </>
  )
}

/** The Ficha técnica of the title page. */
export function FilmViewDetails({
  anime,
  details,
  children,
}: {
  details: Details
  anime?: Pick<FilmPage, 'animeFacts' | 'aniList'>
  /** Under its rows: the way to the whole crew. */
  children?: ReactNode
}) {
  const heading = useId()
  const facts = anime?.animeFacts
  const tags = anime?.aniList?.flatMap((entry) => entry.tags) ?? []
  const hidden = new Set(
    tags.filter((tag) => tag.spoiler).map((tag) => tag.tag),
  )
  const unique = [...new Map(tags.map((t) => [t.tag, t])).values()]
  const extra =
    facts?.studios.filter(
      (studio) => !details.studios.some((other) => other.id === studio.id),
    ) ?? []
  const rows = rowsOf(
    { ...details, studios: [...details.studios, ...extra] },
    'page',
  )
  if (facts?.demographics.length)
    rows.push({
      label: 'Público',
      content: facts.demographics.map((d) => d.name).join(', '),
    })
  if (facts?.voices.length)
    rows.push({
      label: 'Vozes',
      content: (
        <ul className="space-y-1">
          {facts.voices.map((voice) => (
            <li key={voice.id}>
              <AppLink href={personHref(voice.id)} className={PAGE_LINK}>
                {voice.name}
              </AppLink>
              {voice.characters.length > 0 && (
                <span className="text-fg-2">
                  {' '}
                  · {voice.characters.join(', ')}
                </span>
              )}
            </li>
          ))}
        </ul>
      ),
    })
  if (
    !hasFicha(details) &&
    !rows.length &&
    !facts?.sourceWorks.length &&
    !unique.length
  )
    return null
  const visibleTags = details.tags.filter((t) => !hidden.has(t.tag))
  const links = (spoiler: boolean) =>
    unique
      .filter((tag) => hidden.has(tag.tag) === spoiler)
      .map(({ tag, label }) => (
        <AppLink
          key={tag}
          className={PAGE_LINK}
          href={'/explorar?tag-anime=' + encodeURIComponent(tag)}
        >
          {label}
        </AppLink>
      ))
  return (
    <section
      id={SECTION_IDS.details}
      aria-labelledby={heading}
      className="flex flex-col gap-4"
    >
      <h2 id={heading} className="text-title-m">
        {FILM_DETAILS.heading}
      </h2>
      {facts?.sourceWorks.map(({ id, kind, name, authors }) => (
        <p key={id} className="text-body-m">
          {kind === 'manga'
            ? 'Do mangá'
            : kind === 'novel'
              ? 'Do romance'
              : kind === 'light novel'
                ? 'Da light novel'
                : 'Da obra'}{' '}
          {name}
          {authors?.length ? ', de ' + authors.join(', ') : ''}
        </p>
      ))}
      {rows.length > 0 && (
        <dl className="grid grid-cols-[minmax(0,7.5rem)_1fr] items-baseline gap-x-4 text-body-m">
          {rows.map(({ label, content }) => (
            <div
              key={label}
              className="col-span-2 grid grid-cols-subgrid items-center border-b border-line py-1.5 last:border-b-0"
            >
              <dt className="text-caption text-fg-2">{label}</dt>
              <dd className="min-w-0 py-1 break-words">{content}</dd>
            </div>
          ))}
        </dl>
      )}
      {children}
      {unique.length > 0 && (
        <div className="flex flex-col gap-2">
          <h3 className="text-caption text-fg-2">Tags do AniList</h3>
          <div className="flex flex-wrap gap-3">{links(false)}</div>
          {hidden.size > 0 && (
            <FoldRow summary="Tags com spoilers">
              <div className="flex flex-wrap gap-3">{links(true)}</div>
            </FoldRow>
          )}
        </div>
      )}
      {visibleTags.length > 0 && (
        <ul aria-label={FILM_DETAILS.tags} className="flex flex-wrap gap-1.5">
          {visibleTags.map(({ label }) => (
            <li
              key={label}
              className="rounded-sm border border-line px-2.5 py-1 text-caption text-fg-2"
            >
              {label}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
