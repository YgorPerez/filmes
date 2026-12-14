import { AppLink } from '#/ui/app-link'
import type { CastMember, DetailEntity, FilmDetails } from '@filmes/engine'
import { useId, type ReactNode } from 'react'
import { FactsAgeRating } from './age-rating'
import { fichaRating } from './ficha-rating'
import { FILM_DETAILS } from './film-details.copy'
import {
  Carousel,
  CarouselContent,
  CarouselItem,
  CarouselNext,
  CarouselPrevious,
} from './shadcn/carousel'
import {
  CREW_ROLES,
  hasDetails,
  SECTION_IDS,
  SECTION_SCROLL,
} from './film-sections'

// The Ficha técnica of the film page (#990), in the design system: what
// the Catálogo knows of the film beyond its head (#561), a row only for
// what is known, never "desconhecido". Each person links to her page
// (`/nome/<QID>`); countries, languages, studios and distributors are
// plain words. The cast is a row that scrolls sideways, round photos or
// initials, the character under the name. Tags are plain outlined words,
// so a tag never reads as a filter chip (the seat shape is only theirs).
// The Cartaz keeps its own compact form (`film-details.tsx`).

interface Row {
  readonly label: string
  readonly content: ReactNode
}

// A name in a line of text: its hit area 44px tall but invisible
// (`tap-target`), so names that wrap sit at the text's own line height,
// not 44px apart (#1422).
const PERSON_LINK =
  'tap-target text-fg underline decoration-line-strong underline-offset-4 hover:decoration-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink'

const personHref = (id: string) => `/nome/${encodeURIComponent(id)}`

/** "AR" of "Ana Ribeira": the first and the last word's initials. */
const initialsOf = (name: string) => {
  const words = name.trim().split(/\s+/).filter(Boolean)
  const ends = words.length > 1 ? [words[0]!, words.at(-1)!] : words
  return ends.map((word) => word[0]!.toLocaleUpperCase('pt-BR')).join('')
}

const names = (list: ReadonlyArray<{ readonly name: string }>) =>
  list.map(({ name }) => name).join(', ')

// The comma rides on the name before it, never at the start of a line
// (#1297): the name and its comma don't break apart, the space after does.
// The row lays this out inline (#1369): as flex items, the spaces between
// the names collapsed ("A,B") and each name took its own line.
function People({ list }: { list: ReadonlyArray<DetailEntity> }) {
  return list.map((person, index) => (
    <span key={person.id || person.name}>
      <span className="whitespace-nowrap">
        {person.id ? (
          <AppLink href={personHref(person.id)} className={PERSON_LINK}>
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

const counted = (
  [one, many]: readonly [string, string],
  list: ReadonlyArray<unknown>,
) => (list.length > 1 ? many : one)

const wordsRow = (
  label: readonly [string, string],
  list: ReadonlyArray<DetailEntity>,
): Row[] =>
  list.length > 0 ? [{ label: counted(label, list), content: names(list) }] : []

function rowsOf(details: FilmDetails): Row[] {
  return [
    ...(details.runtime
      ? [{ label: FILM_DETAILS.runtime, content: details.runtime }]
      : []),
    ...(fichaRating(details)
      ? [
          {
            label: FILM_DETAILS.ageRating,
            content: <FactsAgeRating details={details} />,
          },
        ]
      : []),
    ...wordsRow(FILM_DETAILS.countries, details.countries),
    ...wordsRow(FILM_DETAILS.languages, details.originalLanguages),
    ...CREW_ROLES.flatMap((role) =>
      details.crew[role].length > 0
        ? [
            {
              label: FILM_DETAILS.crew[role],
              content: <People list={details.crew[role]} />,
            },
          ]
        : [],
    ),
    ...wordsRow(FILM_DETAILS.studios, details.studios),
    ...wordsRow(FILM_DETAILS.distributors, details.distributors),
  ]
}

function Face({ member }: { member: CastMember }) {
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

function CastItem({ member }: { member: CastMember }) {
  const body = (
    <>
      <Face member={member} />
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

function Cast({ cast }: { cast: ReadonlyArray<CastMember> }) {
  const heading = useId()
  if (cast.length === 0) return null
  return (
    <Carousel>
      <div className="flex flex-col gap-2">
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
            <CastItem key={member.id || member.name} member={member} />
          ))}
        </CarouselContent>
      </div>
    </Carousel>
  )
}

export function FilmViewDetails({ details }: { details: FilmDetails }) {
  const heading = useId()
  if (!hasDetails(details)) return null
  const rows = rowsOf(details)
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
      <Cast cast={details.cast} />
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
