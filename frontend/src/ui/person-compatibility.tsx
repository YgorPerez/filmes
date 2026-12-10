// The Compatibilidade on the Pessoa page (#403, map #395): each other
// Pessoa that shares enough rated films with her, most agreement first,
// with the films where the two agree and diverge most.
import type { Compatibility, CompatibilityFilm } from '@filmes/engine'
import { comparePath, personPath } from '#/content/paths'
import { Panel } from './ds/panel'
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
        <ul className="flex flex-col">
          {others.map((other) => {
            // The Dono who looks is "Você" on another's page too (#1299).
            const theirs =
              other.person === viewer ? COMPATIBILITY.you : other.name
            return (
              <li
                key={other.person}
                className="flex flex-col gap-sm border-rule py-md not-first:border-t"
              >
                <p className="flex flex-wrap items-center gap-x-sm">
                  <a
                    href={personPath(other.person, other.person === viewer)}
                    className="inline-flex min-h-11 items-center font-semibold text-ink"
                  >
                    {theirs}
                  </a>
                  <Meta
                    parts={[
                      COMPATIBILITY.agreement(other.agreement),
                      COMPATIBILITY.shared(other.shared),
                    ]}
                  />
                  <a
                    href={comparePath(person, other.person)}
                    aria-label={COMPATIBILITY.compareLabel(other.name)}
                    className="inline-flex min-h-11 min-w-11 items-center text-meta text-ink underline"
                  >
                    {COMPATIBILITY.compare}
                  </a>
                </p>
                <Films
                  title={COMPATIBILITY.agree}
                  films={other.agree}
                  names={[said ?? COMPATIBILITY.you, theirs]}
                />
                <Films
                  title={COMPATIBILITY.diverge}
                  films={other.diverge}
                  names={[said ?? COMPATIBILITY.you, theirs]}
                />
              </li>
            )
          })}
        </ul>
      )}
    </Panel>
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
