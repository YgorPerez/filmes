import { AppLink } from '#/ui/app-link'
import type {
  CastMember,
  DetailEntity,
  FilmCrew,
  FilmDetails as Details,
} from '@filmes/engine'
import { useId, type ReactNode } from 'react'
import { FactsAgeRating } from './age-rating'
import { fichaRating } from './ficha-rating'
import { FILM_DETAILS } from './film-details.copy'
import { FoldRow } from './kit/fold-row'
import {
  Carousel,
  CarouselContent,
  CarouselItem,
  CarouselNext,
  CarouselPrevious,
} from './shadcn/carousel'

// The Ficha técnica (#561): what the Catalog knows of a film beyond its
// card, from the engine's `filmDetails` (#558). A row only for what is
// known, never "desconhecido"; a film with nothing known shows nothing.
// Each person links to her page (`/nome/<QID>`); countries, languages,
// studios and distributors are plain words. The cast is a row of round
// photos, the initials where there is none, with the character below.
// Tags are quiet chips, outlined and without a dot, so a tag never reads
// as a genre.
//
// Two densities: `full` for the film page and the film sheet; `compact`
// for the Cartaz's card, one line of country · language · the top 3 of
// the cast, and the rest behind the "Ficha técnica" fold (open, with no
// fold, when the card's own "Mais sobre" fold holds it, #1039). The card has
// its own duration chip and ClassInd badge, so the compact form leaves
// them out.

type Density = 'full' | 'compact'

interface Row {
  readonly label: string
  readonly content: ReactNode
}

const CREW_ROLES: ReadonlyArray<keyof FilmCrew> = [
  'director',
  'writer',
  'cinematography',
  'producer',
  'music',
]

// A name in a line of text: its drawn box 24px tall at least (#970,
// WCAG 2.2 target size), its hit area 44px (`tap-target`).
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
function People({ list }: { list: ReadonlyArray<DetailEntity> }) {
  return list.map((person, index) => (
    <span key={person.id || person.name}>
      <span className={person.id ? 'whitespace-nowrap' : undefined}>
        {person.id ? (
          <AppLink
            href={personHref(person.id)}
            className={`${PERSON_LINK} whitespace-normal`}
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

const crewRows = (crew: FilmCrew): Row[] =>
  CREW_ROLES.flatMap((role) =>
    crew[role].length > 0
      ? [
          {
            label: FILM_DETAILS.crew[role],
            content: <People list={crew[role]} />,
          },
        ]
      : [],
  )

/** The facts of a film, the cast and tags apart. The compact form leaves
 * out what its line and the card already say. */
function rowsOf(details: Details, density: Density): Row[] {
  const full = density === 'full'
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
    ...crewRows(details.crew),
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
  const Label = density === 'full' ? 'h3' : 'p'
  return (
    <Carousel>
      <div className="flex flex-col gap-xs">
        <div className="flex items-center justify-between gap-md">
          <Label
            id={heading}
            className="font-display text-meta-strong text-ink-2"
          >
            {FILM_DETAILS.cast}
          </Label>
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
