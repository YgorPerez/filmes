import { AppLink } from '#/ui/app-link'
// The Compatibilidade on the Pessoa page (#403, map #395): each other
// Pessoa that shares enough rated films with her, most agreement first,
// with the films where the two agree and diverge most, folded (#1364).
import type { Compatibility, CompatibilityFilm } from '@filmes/engine'
import { comparePath, personPath } from '#/content/paths'
import type { ReactNode } from 'react'
import { Panel } from './ds/panel'
import { FoldRow } from './kit/fold-row'
import { Meta } from './person-parts'
import { COMPATIBILITY } from './person-compatibility.copy'

type CompatibilitySectionProps = {
  /** Hers, the Pessoa of the page. */
  name: string
  /** The logged-in Dono's slug: her own page is Meu gosto. */
  viewer: string
  compatibility: Compatibility
}

export function CompatibilitySection({
  name,
  viewer,
  compatibility,
}: CompatibilitySectionProps) {
  const { person, others, minShared } = compatibility
  // Her own page speaks to her (#972).
  const own = person === viewer
  const said = own ? null : name
  return (
    <Panel
      id="compatibilidade"
      title={COMPATIBILITY.title}
      aside={others.length > 0 ? String(others.length) : undefined}
      lead={others.length > 0 ? COMPATIBILITY.lead(said) : undefined}
    >
      {others.length === 0 ? (
        <p className="text-ink-2">{COMPATIBILITY.none(said, minShared)}</p>
      ) : (
        <TopOthers
          others={others}
          row={(other) => (
            <OtherRow
              key={other.person}
              other={other}
              person={person}
              viewer={viewer}
              said={said}
            />
          )}
        />
      )}
    </Panel>
  )
}

type Other = Compatibility['others'][number]

/** Up to this many Pessoas show open; the rest fold behind "Ver todos"
 * (#1364): with their films, each ran hundreds of pixels. */
const OTHERS_OPEN = 5

function TopOthers({
  others,
  row,
}: {
  others: readonly Other[]
  row: (other: Other) => ReactNode
}) {
  const first = others.slice(0, OTHERS_OPEN)
  const rest = others.slice(OTHERS_OPEN)
  return (
    <>
      <ul className="flex flex-col">{first.map(row)}</ul>
      {rest.length > 0 && (
        <FoldRow summary={COMPATIBILITY.seeAll(others.length)}>
          <ul className="flex flex-col">{rest.map(row)}</ul>
        </FoldRow>
      )}
    </>
  )
}

/** One Pessoa: her name, the agreement, Comparar, and, folded (#1364), the
 * films where the two agree and diverge most. */
function OtherRow({
  other,
  person,
  viewer,
  said,
}: {
  other: Other
  person: string
  viewer: string
  said: string | null
}) {
  // The Dono who looks is "Você" on another's page too (#1299).
  const theirs = other.person === viewer ? COMPATIBILITY.you : other.name
  const names = [said ?? COMPATIBILITY.you, theirs] as const
  return (
    <li className="flex flex-col border-rule py-sm not-first:border-t">
      <p className="flex flex-wrap items-center gap-x-sm">
        <AppLink
          href={personPath(other.person, other.person === viewer)}
          className="inline-flex min-h-11 items-center font-semibold text-ink"
        >
          {theirs}
        </AppLink>
        <Meta
          parts={[
            COMPATIBILITY.agreement(other.agreement),
            COMPATIBILITY.shared(other.shared),
          ]}
        />
        <AppLink
          href={comparePath(person, other.person)}
          aria-label={COMPATIBILITY.compareLabel(other.name)}
          className="inline-flex min-h-11 min-w-11 items-center text-meta text-ink underline"
        >
          {COMPATIBILITY.compare}
        </AppLink>
      </p>
      {other.agree.length + other.diverge.length > 0 && (
        <FoldRow summary={COMPATIBILITY.films}>
          <Films
            title={COMPATIBILITY.agree}
            films={other.agree}
            names={names}
          />
          <Films
            title={COMPATIBILITY.diverge}
            films={other.diverge}
            names={names}
          />
        </FoldRow>
      )}
    </li>
  )
}

function Films({
  title,
  films,
  names: [mine, theirs],
}: {
  title: string
  films: readonly CompatibilityFilm[]
  names: readonly [string, string]
}) {
  if (films.length === 0) return null
  return (
    <div className="flex flex-col gap-2xs">
      <h3 className="text-meta-strong text-ink-2">{title}</h3>
      <ul className="flex flex-col gap-2xs">
        {films.map((film) => (
          <li key={film.filmId} className="flex flex-wrap gap-x-sm">
            <span>{COMPATIBILITY.film(film.title, film.year)}</span>
            <Meta
              parts={[
                COMPATIBILITY.ratings(mine, film.mine, theirs, film.theirs),
              ]}
            />
          </li>
        ))}
      </ul>
    </div>
  )
}
