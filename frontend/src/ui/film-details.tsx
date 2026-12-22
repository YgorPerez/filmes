import type {
  ClassIndRating,
  ContentNote,
  ContentNotes,
  CastMember,
  DetailEntity,
  FilmCrew,
  FilmDetails as Details,
} from '@filmes/engine'
import { Chip } from './ds/chip'
import {
  ageRatingLabel,
  foreignRating,
  foreignRatingPrefix,
  CREW_ROLES,
  hasDetails,
  SECTION_IDS,
  SECTION_SCROLL,
  FILM_DETAILS,
} from './film-declared'
import { AppLink } from './ds/button'
import { useState, useId, type ReactNode } from 'react'
import type { LoadContentNotes } from './film-declared'
import { FoldRow } from './ds/fold-row'
import { PendingLine } from './ds/button'
import {
  Carousel,
  CarouselContent,
  CarouselItem,
  CarouselNext,
  CarouselPrevious,
} from './shadcn/carousel'
import { ratingCountry } from './film-declared'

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
  L: 'bg-classind-l text-on-sticker',
  '10': 'bg-classind-10 text-on-classind',
  '12': 'bg-classind-12 text-on-sticker',
  '14': 'bg-classind-14 text-on-sticker',
  '16': 'bg-classind-16 text-on-classind',
  '18': 'bg-classind-18 text-on-classind border border-case-edge',
}

export function AgeRating({ rating }: { rating: ClassIndRating }) {
  return (
    <span
      role="img"
      aria-label={ageRatingLabel(rating)}
      className={`inline-flex size-7 shrink-0 items-center justify-center rounded-cover font-display text-title-m leading-none tabular-nums ${FACES[rating]}`}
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
    <div className="flex flex-col gap-sm">
      {has.length > 0 && (
        <>
          <p className="font-display text-label text-ink-2 uppercase">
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
        <p className="text-meta text-ink-2">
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
    <ul aria-label={name} className="flex flex-col gap-xs">
      {notes.map((note) => (
        <li key={note.label} className="text-evidence">
          {note.label}{' '}
          <span lang="en" className="text-ink-2">
            “{note.topic}”
          </span>{' '}
          <span className="text-meta text-ink-2">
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
      <p className="text-meta text-ink-2">
        {notes.line ?? notes.warnings[0] ?? CONTENT_NOTES.nothingClear}
      </p>
    )
  }
  return (
    <p role="status" className="text-meta text-ink-2">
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
// her page (`/nome/<QID>`); countries, languages, studios and distributors are plain words. The cast is a row of
// round photos, the initials where there is none, with the character below. Tags are quiet chips, outlined and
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
  'tap-target inline-block min-h-6 leading-6 text-ink underline decoration-rule underline-offset-3 hover:decoration-ink'

const personHref = (id: string) => `/nome/${encodeURIComponent(id)}`

/** "AR" of "Ana Ribeira": the first and the last word's initials. */
const initialsOf = (name: string) => {
  const words = name.trim().split(/\s+/).filter(Boolean)
  const ends = words.length > 1 ? [words[0]!, words.at(-1)!] : words
  return ends.map((word) => word[0]!.toLocaleUpperCase('pt-BR')).join('')
}

const names = (list: ReadonlyArray<{ readonly name: string }>) =>
  list.map(({ name }) => name).join(', ')

/** People, each a link to her page when she has a QID. The comma stays
 * with the name before it (#1239): the link is an inline-block, and a
 * comma after one could start the next line. The name inside the link
 * still wraps, so a long one keeps to the column. */
function People({
  list,
  page,
}: {
  page: boolean
  list: ReadonlyArray<DetailEntity>
}) {
  return list.map((person, index) => (
    <span key={person.id || person.name}>
      <span className={page || person.id ? 'whitespace-nowrap' : undefined}>
        {person.id ? (
          <AppLink
            href={personHref(person.id)}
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

const crewRows = (crew: FilmCrew, page: boolean): Row[] =>
  CREW_ROLES.flatMap((role) =>
    crew[role].length > 0
      ? [
          {
            label: FILM_DETAILS.crew[role],
            content: <People page={page} list={crew[role]} />,
          },
        ]
      : [],
  )

/** The facts of a film, the cast and tags apart. The compact form leaves
 * out what its line and the card already say. */
function rowsOf(details: Details, density: Density | 'page'): Row[] {
  const full = density !== 'compact'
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
    ...(full ? wordsRow(FILM_DETAILS.countries, details.countries) : []),
    ...(full
      ? wordsRow(FILM_DETAILS.languages, details.originalLanguages)
      : []),
    ...crewRows(details.crew, density === 'page'),
    ...wordsRow(FILM_DETAILS.studios, details.studios),
    ...wordsRow(FILM_DETAILS.distributors, details.distributors),
  ]
}

function Facts({ rows }: { rows: Row[] }) {
  if (rows.length === 0) return null
  return (
    <dl className="grid grid-cols-[minmax(0,7.5rem)_1fr] gap-x-lg gap-y-sm text-meta">
      {rows.map(({ label, content }) => (
        <div key={label} className="contents">
          <dt className="font-display text-meta-strong text-ink-2">{label}</dt>
          <dd className="min-w-0 break-words text-ink">{content}</dd>
        </div>
      ))}
    </dl>
  )
}

function Face({ member }: { member: CastMember }) {
  const ring = 'size-14 shrink-0 rounded-round border border-rule'
  return member.photo ? (
    <img
      src={member.photo}
      alt=""
      width={56}
      height={56}
      decoding="async"
      loading="lazy"
      className={`${ring} bg-surface-2 object-cover`}
    />
  ) : (
    <span
      aria-hidden="true"
      className={`${ring} inline-flex items-center justify-center bg-surface-2 font-display text-row-title text-ink-2`}
    >
      {initialsOf(member.name)}
    </span>
  )
}

function CastItem({ member }: { member: CastMember }) {
  const body = (
    <>
      <Face member={member} />
      <span className="font-display text-meta-strong break-words text-ink">
        {member.name}
      </span>
    </>
  )
  return (
    <CarouselItem className="w-22">
      <div className="flex flex-col items-center gap-2xs text-center">
        {member.id ? (
          <AppLink
            href={personHref(member.id)}
            className="flex flex-col items-center gap-2xs rounded-cover hover:underline"
          >
            {body}
          </AppLink>
        ) : (
          body
        )}
        {member.character && (
          <span className="text-source break-words text-ink-2">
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
      <div className="flex flex-col gap-xs">
        <div className="flex items-center justify-between gap-md">
          <Heading
            id={heading}
            className="font-display text-meta-strong text-ink-2"
          >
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
    <ul aria-label={FILM_DETAILS.tags} className="flex flex-wrap gap-xs">
      {tags.map(({ label }) => (
        <li
          key={label}
          className="rounded-pill border border-rule px-2.25 py-1.25 font-display text-chip text-ink-2"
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
      <div className="flex flex-col gap-md">
        {line && <p className="text-meta break-words text-ink-2">{line}</p>}
        {rest}
      </div>
    )
  return (
    <div className="flex flex-col gap-2xs">
      {line && <p className="text-meta break-words text-ink-2">{line}</p>}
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
    <section aria-labelledby={heading} className="flex flex-col gap-lg">
      <h2 id={heading} className="font-display text-row-title">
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

function PageFace({ member }: { member: CastMember }) {
  const ring = 'size-16 shrink-0 rounded-full border border-line bg-sunken'
  return member.photo ? (
    <img
      src={member.photo}
      alt=""
      width={64}
      height={64}
      decoding="async"
      loading="lazy"
      className={`${ring} object-cover`}
    />
  ) : (
    <span
      aria-hidden="true"
      className={`${ring} inline-flex items-center justify-center text-title-s text-fg-2`}
    >
      {initialsOf(member.name)}
    </span>
  )
}

function PageCastItem({ member }: { member: CastMember }) {
  const body = (
    <>
      <PageFace member={member} />
      <span className="text-control-s break-words text-fg">{member.name}</span>
    </>
  )
  return (
    <CarouselItem className="w-22">
      <div className="flex flex-col items-center gap-1 text-center">
        {member.id ? (
          <AppLink
            href={personHref(member.id)}
            className="flex flex-col items-center gap-1.5 rounded-md hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink"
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

function PageCast({ cast }: { cast: ReadonlyArray<CastMember> }) {
  const heading = useId()
  if (cast.length === 0) return null
  return (
    <Carousel>
      <div
        id={SECTION_IDS.cast}
        className={`flex flex-col gap-2 ${SECTION_SCROLL}`}
      >
        <div className="flex items-center justify-between gap-3">
          <h3 id={heading} className="text-title-s">
            {FILM_DETAILS.cast}
          </h3>
          <div className="flex gap-1">
            <CarouselPrevious />
            <CarouselNext />
          </div>
        </div>
        <CarouselContent aria-labelledby={heading} variant="cast">
          {cast.map((member) => (
            <PageCastItem key={member.id || member.name} member={member} />
          ))}
        </CarouselContent>
      </div>
    </Carousel>
  )
}

export function FilmViewDetails({ details }: { details: Details }) {
  const heading = useId()
  if (!hasDetails(details)) return null
  const rows = rowsOf(details, 'page')
  return (
    <section
      id={SECTION_IDS.details}
      aria-labelledby={heading}
      className={`flex flex-col gap-4 ${SECTION_SCROLL}`}
    >
      <h2 id={heading} className="text-title-m">
        {FILM_DETAILS.heading}
      </h2>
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
      <PageCast cast={details.cast} />
      {details.tags.length > 0 && (
        <ul aria-label={FILM_DETAILS.tags} className="flex flex-wrap gap-1.5">
          {details.tags.map(({ label }) => (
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
