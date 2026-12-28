import type { DetailEntity, FilmDetails } from '@filmes/engine'
import { facetHref, type FacetKind } from '@filmes/finder/facet-page'
import { fichaPeople } from '@filmes/finder/ficha'
import { moreNames } from '@filmes/finder/title-page'
import { useId, useState, type ReactNode } from 'react'
import { AppLink } from './ds/button'
import { CountryFlag } from './ds/country-flag'
import { PersonPortrait } from './ds/person-portrait'
import { StudioLogo } from './ds/studio-logo'
import { FACE_ROLES, FILM_DETAILS, personHref } from './ficha-words'

// The top of the title page's Ficha técnica (#4524): who directed, wrote and scored it as portraits, the studios as
// their logos and the countries as their flags, each a way to its page. The app's is `packages/finder/ficha-pictures.tsx`.

const GRID =
  '-mx-1 grid grid-cols-[repeat(auto-fill,minmax(6.5rem,1fr))] gap-x-1 gap-y-2'
const UNDERLINE =
  'underline decoration-line-strong underline-offset-4 group-hover:decoration-fg'
/** The room of the focus ring. */
const CELL = 'min-w-0 p-1'

export function FichaPictures({ details }: { details: FilmDetails }) {
  const { studios, countries, pictures } = details
  return (
    <>
      <People details={details} />
      <Tiles kind="studio" words={FILM_DETAILS.studios} list={studios}>
        {({ id, name }) => (
          <span className={id === null ? undefined : UNDERLINE}>
            <StudioLogo
              name={name}
              logo={id === null ? undefined : pictures?.studios[id]}
            />
          </span>
        )}
      </Tiles>
      <Tiles kind="country" words={FILM_DETAILS.countries} list={countries}>
        {({ id, name, code }) => (
          <span className="flex flex-col gap-1.5">
            {code && <CountryFlag code={code} size="tile" />}
            <span
              className={`text-control-s leading-tight break-words ${id === null ? '' : UNDERLINE}`}
            >
              {name}
            </span>
          </span>
        )}
      </Tiles>
    </>
  )
}

function People({ details: { crew, pictures } }: { details: FilmDetails }) {
  const [all, show] = useState(false)
  const { few, more } = fichaPeople(
    FACE_ROLES.map((role) => ({
      label: FILM_DETAILS.crew[role],
      people: crew[role].map(({ id, name }) => ({
        id,
        name,
        photo: id === null ? undefined : pictures?.people[id],
      })),
    })),
  )
  if (few.length === 0) return null
  return (
    <div className="flex flex-col items-start gap-1">
      <ul aria-label={FILM_DETAILS.faces} className={`${GRID} self-stretch`}>
        {(all ? [...few, ...more] : few).map(
          ({ key, id, name, photo, roles }) => (
            <li key={key} className={CELL}>
              <PersonPortrait
                name={name}
                detail={roles.join(', ')}
                photo={photo}
                href={id && personHref(id)}
                sizes="128px"
              />
            </li>
          ),
        )}
      </ul>
      {more.length > 0 && !all && (
        <button
          type="button"
          aria-label={`${FILM_DETAILS.faces}: ${moreNames(more.length)}`}
          className="tap-target cursor-pointer text-body-m text-brand-ink underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink"
          onClick={() => show(true)}
        >
          {moreNames(more.length)}
        </button>
      )}
    </div>
  )
}

/** The studios or the countries, under what they are. */
function Tiles<T extends DetailEntity>({
  kind,
  words: [one, many],
  list,
  children,
}: {
  kind: FacetKind
  words: readonly [string, string]
  list: ReadonlyArray<T>
  children: (item: T) => ReactNode
}) {
  const heading = useId()
  if (list.length === 0) return null
  return (
    <div className="flex flex-col gap-1">
      <h3 id={heading} className="text-caption text-fg-2">
        {list.length > 1 ? many : one}
      </h3>
      <ul aria-labelledby={heading} className={GRID}>
        {list.map((item) => (
          <li key={item.id ?? item.name} className={CELL}>
            {item.id === null ? (
              children(item)
            ) : (
              <AppLink
                href={facetHref({ kind, id: item.id })}
                className="group tap-target block rounded-md text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink"
              >
                {children(item)}
              </AppLink>
            )}
          </li>
        ))}
      </ul>
    </div>
  )
}
