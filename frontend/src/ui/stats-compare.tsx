import type {
  CompareSide,
  CompareStats,
  CompatibilityFilm,
} from '@filmes/engine'
import { personPath } from '#/content/paths'
import { BarList, type BarItem } from './kit/bar-list'
import { HistogramPair } from './kit/histogram-pair'
import { Screen } from './ds/screen'
import { Avatar } from './kit/person'
import { Panel } from './ds/panel'
import { StatTile } from './kit/stat-tile'
import { Alert, Meta } from './person-parts'
import { COMPARE } from './stats-compare.copy'

// The taste comparison of two Pessoas (#622, map #586), at
// `/pessoas/<a>/comparar/<b>`, from a row of her Compatibilidade: the
// tiles of both, their Notas side by side, the films both rated high and
// the ones they disagree on most, and each one's genres, decades and
// directors in two columns, each in her colour with her initial.

/** Each side's colour and initial, in the order of the page. */
const personOf = (side: CompareSide, index: number) => ({
  color: index + 1,
  initial: side.name.charAt(0).toUpperCase(),
  name: side.name,
})

export function CompareScreen({
  slug,
  own,
  page,
  viewer,
}: {
  /** The first Pessoa, the page the link came from. */
  slug: string
  /** Her page is Meu gosto: the Dono looking from her own. */
  own: boolean
  /** Null when the engine cannot run here. */
  page: CompareStats | null
  /** The slug of the Dono who looks: "Você" in the title (#1096). */
  viewer?: string
}) {
  const [a, b] = page?.people ?? []
  const name = a?.name ?? slug
  const side =
    viewer === undefined
      ? null
      : a?.person === viewer
        ? 'a'
        : b?.person === viewer
          ? 'b'
          : null
  return (
    <Screen
      title={
        a === undefined || b === undefined
          ? COMPARE.back(name)
          : COMPARE.title(a.name, b.name, side)
      }
      lead={
        a === undefined || b === undefined
          ? undefined
          : COMPARE.lead(a.name, b.name, side)
      }
      back={{ href: personPath(slug, own), label: COMPARE.back(name) }}
    >
      {page === null || a === undefined || b === undefined ? (
        <Alert>{COMPARE.unavailable}</Alert>
      ) : (
        <CompareBody page={page} sides={[a, b]} />
      )}
    </Screen>
  )
}

/** The two side by side, once the engine gave both. */
function CompareBody({
  page,
  sides: [a, b],
}: {
  page: CompareStats
  sides: [CompareSide, CompareSide]
}) {
  return (
    <>
      <Tiles page={page} />
      <Sides sides={[a, b]} />
      <Ratings sides={[a, b]} />
      <Films
        id="adorados-em-comum"
        copy={COMPARE.bothLoved}
        films={page.bothLoved}
        names={[a.name, b.name]}
        none={COMPARE.bothLoved.none}
      />
      <Films
        id="discordam"
        copy={COMPARE.disagreements}
        films={page.disagreements}
        names={[a.name, b.name]}
        none={COMPARE.disagreements.none(page.minShared)}
      />
      {COMPARE.sections.map((section) => (
        <Paired
          key={section.id}
          id={section.id}
          title={section.title}
          sides={[a, b]}
          items={(side) => itemsOf(side, section.part)}
        />
      ))}
    </>
  )
}

function Tiles({ page }: { page: CompareStats }) {
  const { tiles } = COMPARE
  return (
    <div className="grid grid-cols-2 gap-sm sm:grid-cols-3">
      <StatTile
        value={page.agreement === null ? '–' : COMPARE.percent(page.agreement)}
        label={
          page.agreement === null
            ? tiles.noAgreement(page.minShared)
            : tiles.agreement
        }
      />
      <StatTile value={page.bothSeen} label={tiles.bothSeen(page.bothSeen)} />
      <StatTile value={page.shared} label={tiles.shared(page.shared)} />
    </div>
  )
}

/** Each one's films and mean, in two columns. */
function Sides({ sides }: { sides: readonly [CompareSide, CompareSide] }) {
  return (
    <Panel id="cada-pessoa" title={COMPARE.eachOne}>
      <div className="grid grid-cols-2 gap-sm">
        {sides.map((side, index) => (
          <div key={side.person} className="flex min-w-0 flex-col gap-sm">
            <Who side={side} index={index} />
            <StatTile
              value={side.films}
              label={COMPARE.tiles.films(side.films)}
            />
            <StatTile
              value={COMPARE.mean(side.ratings.mean)}
              label={COMPARE.tiles.mean}
            />
          </div>
        ))}
      </div>
    </Panel>
  )
}

/** Her initial in her colour and her name. */
function Who({ side, index }: { side: CompareSide; index: number }) {
  return (
    <h3 className="flex min-w-0 items-center gap-xs text-body font-semibold text-ink">
      <Avatar person={personOf(side, index)} />
      <span className="truncate">{side.name}</span>
    </h3>
  )
}

function Ratings({ sides }: { sides: readonly [CompareSide, CompareSide] }) {
  const copy = COMPARE.ratings
  const rated = sides.some((side) => side.ratings.count > 0)
  return (
    <Panel id="notas" title={copy.title} lead={rated ? copy.lead : copy.none}>
      {rated && (
        <HistogramPair
          caption={copy.caption(sides[0].name, sides[1].name)}
          series={[
            {
              person: personOf(sides[0], 0),
              counts: sides[0].ratings.buckets.map((b) => b.count),
            },
            {
              person: personOf(sides[1], 1),
              counts: sides[1].ratings.buckets.map((b) => b.count),
            },
          ]}
        />
      )}
    </Panel>
  )
}

function Films({
  id,
  copy,
  films,
  names: [mine, theirs],
  none,
}: {
  id: string
  copy: { readonly title: string; readonly lead: string }
  films: readonly CompatibilityFilm[]
  names: readonly [string, string]
  none: string
}) {
  return (
    <Panel
      id={id}
      title={copy.title}
      aside={films.length > 0 ? String(films.length) : undefined}
      lead={films.length > 0 ? copy.lead : undefined}
    >
      {films.length === 0 ? (
        <p className="text-ink-2">{none}</p>
      ) : (
        <ul className="flex flex-col gap-2xs">
          {films.map((film) => (
            <li key={film.filmId} className="flex flex-wrap gap-x-sm">
              <span>{COMPARE.film(film.title, film.year)}</span>
              <Meta
                parts={[
                  COMPARE.ratingsOf(mine, film.mine, theirs, film.theirs),
                ]}
              />
            </li>
          ))}
        </ul>
      )}
    </Panel>
  )
}

type Part = (typeof COMPARE.sections)[number]['part']

/** One side's bars for a section: the most watched genres or directors,
 * or her decades, oldest first. */
const itemsOf = (side: CompareSide, part: Part): readonly BarItem[] =>
  part === 'decades'
    ? side.decades.map((d) => ({ label: String(d.decade), value: d.films }))
    : side[part].mostWatched.map((item) => ({
        label: item.label,
        value: item.films,
      }))

/** A section in two columns, one per Pessoa, side by side from the tablet
 * up and one under the other on a phone. */
function Paired({
  id,
  title,
  sides,
  items,
}: {
  id: string
  title: string
  sides: readonly [CompareSide, CompareSide]
  items: (side: CompareSide) => readonly BarItem[]
}) {
  return (
    <Panel id={id} title={title}>
      <div className="grid gap-xl sm:grid-cols-2">
        {sides.map((side, index) => {
          const bars = items(side)
          return (
            <div key={side.person} className="flex min-w-0 flex-col gap-md">
              <Who side={side} index={index} />
              {bars.length === 0 ? (
                <p className="text-ink-2">{COMPARE.empty(side.name)}</p>
              ) : (
                <BarList
                  caption={COMPARE.caption(title, side.name)}
                  items={bars}
                  color={index + 1}
                />
              )}
            </div>
          )
        })}
      </div>
    </Panel>
  )
}
