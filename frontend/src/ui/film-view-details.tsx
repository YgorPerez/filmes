import type {
  CastMember,
  DetailEntity,
  FilmCrew,
  FilmDetails,
} from '@filmes/engine'
import { useId, type ReactNode } from 'react'
import { AgeRating } from './age-rating'
import { FILM_DETAILS } from './film-details.copy'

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

const CREW_ROLES: ReadonlyArray<keyof FilmCrew> = [
  'director',
  'writer',
  'cinematography',
  'producer',
  'music',
]

// A name in a line of text, its hit area 44px tall.
const PERSON_LINK =
  'inline-flex min-h-11 items-center text-fg underline decoration-line-strong underline-offset-4 hover:decoration-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink'

const personHref = (id: string) => `/nome/${encodeURIComponent(id)}`

/** "AR" of "Ana Ribeira": the first and the last word's initials. */
const initialsOf = (name: string) => {
  const words = name.trim().split(/\s+/).filter(Boolean)
  const ends = words.length > 1 ? [words[0]!, words.at(-1)!] : words
  return ends.map((word) => word[0]!.toLocaleUpperCase('pt-BR')).join('')
}

const names = (list: ReadonlyArray<{ readonly name: string }>) =>
  list.map(({ name }) => name).join(', ')

function People({ list }: { list: ReadonlyArray<DetailEntity> }) {
  return list.map((person, index) => (
    <span key={person.id || person.name}>
      {index > 0 && ', '}
      {person.id ? (
        <a href={personHref(person.id)} className={PERSON_LINK}>
          {person.name}
        </a>
      ) : (
        person.name
      )}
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
    ...(details.ageRating
      ? [
          {
            label: FILM_DETAILS.ageRating,
            content: <AgeRating rating={details.ageRating} />,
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
    <li className="flex w-22 shrink-0 flex-col items-center gap-1 text-center">
      {member.id ? (
        <a
          href={personHref(member.id)}
          className="flex flex-col items-center gap-1.5 rounded-md hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink"
        >
          {body}
        </a>
      ) : (
        body
      )}
      {member.character && (
        <span className="text-caption break-words text-fg-2">
          {member.character}
        </span>
      )}
    </li>
  )
}

function Cast({ cast }: { cast: ReadonlyArray<CastMember> }) {
  const heading = useId()
  if (cast.length === 0) return null
  return (
    <div className="flex flex-col gap-2">
      <h3 id={heading} className="text-title-s">
        {FILM_DETAILS.cast}
      </h3>
      <ul
        aria-labelledby={heading}
        className="-mx-4 flex gap-3 overflow-x-auto overscroll-x-contain px-4 pb-1"
      >
        {cast.map((member) => (
          <CastItem key={member.id || member.name} member={member} />
        ))}
      </ul>
    </div>
  )
}

export function FilmViewDetails({ details }: { details: FilmDetails }) {
  const heading = useId()
  const rows = rowsOf(details)
  if (
    rows.length === 0 &&
    details.cast.length === 0 &&
    details.tags.length === 0
  )
    return null
  return (
    <section aria-labelledby={heading} className="flex flex-col gap-4">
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
              <dd className="flex min-h-8 min-w-0 flex-wrap items-center break-words">
                {content}
              </dd>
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
