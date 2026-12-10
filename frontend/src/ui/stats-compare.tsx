import type {
  CompareSide,
  CompareStats,
  CompatibilityFilm,
} from '@filmes/engine'
import { personColors } from '@filmes/engine/person-colors'
import { personPath } from '#/content/paths'
import { Bar } from './kit/bar-list'
import { HistogramPair } from './kit/histogram-pair'
import { Screen } from './ds/screen'
import { Avatar } from './kit/person'
import { Panel } from './ds/panel'
import { StatTile } from './kit/stat-tile'
import { Alert, Meta } from './person-parts'
import { capitalized, YOU } from './group-stats.copy'
import { COMPARE } from './stats-compare.copy'
import { PREVIEW, ShowAll } from './stats-ranking'
import { STATS } from './stats.copy'

// The taste comparison of two Pessoas (#622, map #586), at
// `/pessoas/<a>/comparar/<b>`, from a row of her Compatibilidade: the
// tiles of both, their Notas side by side, the films both rated high and
// the ones they disagree on most, and each one's genres, decades and
// directors in two columns, each in her colour with her initial. Each list
// shows its first five and "Ver todos" for the rest (#1289).

/** One of the two as the page shows her: her colour and initial, and her
 * name, "você" for the Dono who looks (#1233). */
interface Shown {
  readonly side: CompareSide
  readonly color: number
  readonly initial: string
  readonly name: string
}

const shownOf = (
  sides: readonly [CompareSide, CompareSide],
  viewer: string | undefined,
): [Shown, Shown] => {
  // Her colour by her slug (#1224): the same whichever side opened the
  // page, so A with B and B with A paint each one alike.
  const colors = personColors(sides.map((s) => s.person))
  const one = (side: CompareSide): Shown => ({
    side,
    color: colors.get(side.person) ?? 1,
    initial: side.name.charAt(0).toUpperCase(),
    name: side.person === viewer ? YOU : side.name,
  })
  return [one(sides[0]), one(sides[1])]
}

/** Her colour, initial and name at the start of a label: "Você". */
const label = (shown: Shown) => ({ ...shown, name: capitalized(shown.name) })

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
      back={{ href: personPath(slug, own), label: COMPARE.back(name, own) }}
    >
      {page === null || a === undefined || b === undefined ? (
        <Alert>{COMPARE.unavailable}</Alert>
      ) : (
        <CompareBody page={page} sides={shownOf([a, b], viewer)} />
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
  sides: [Shown, Shown]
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
      {COMPARE.sections.map((section) => {
        const rows = rowsOf([a.side, b.side], section.part)
        return standsOut(rows) ? (
          <Paired
            key={section.id}
            id={section.id}
            title={section.title}
            sides={[a, b]}
            rows={rows}
          />
        ) : null
      })}
    </>
  )
}

/** The agreement tile only once it has a number (#1428): a "–" said
 * nothing that "Onde mais discordam" does not say. */
function Tiles({ page }: { page: CompareStats }) {
  const { tiles } = COMPARE
  return (
    <div className="grid grid-cols-2 gap-sm sm:grid-cols-3">
      {page.agreement !== null && (
        <StatTile
          value={COMPARE.percent(page.agreement)}
          label={tiles.agreement}
        />
      )}
      <StatTile value={page.bothSeen} label={tiles.bothSeen(page.bothSeen)} />
      <StatTile value={page.shared} label={tiles.shared(page.shared)} />
    </div>
  )
}

/** Each one's films and mean, in two columns. */
function Sides({ sides }: { sides: readonly [Shown, Shown] }) {
  return (
    <Panel id="cada-pessoa" title={COMPARE.eachOne}>
      <div className="grid grid-cols-2 gap-sm">
        {sides.map((shown) => (
          <div key={shown.side.person} className="flex min-w-0 flex-col gap-sm">
            <Who shown={shown} />
            <StatTile
              value={shown.side.films}
              label={COMPARE.tiles.films(shown.side.films)}
            />
            {shown.side.ratings.mean !== null && (
              <StatTile
                value={COMPARE.mean(shown.side.ratings.mean)}
                label={COMPARE.tiles.mean}
              />
            )}
          </div>
        ))}
      </div>
    </Panel>
  )
}

/** Her initial in her colour and her name. */
function Who({ shown }: { shown: Shown }) {
  return (
    <h3 className="flex min-w-0 items-center gap-xs text-body font-semibold text-ink">
      <Avatar person={shown} />
      <span className="truncate">{capitalized(shown.name)}</span>
    </h3>
  )
}

function Ratings({ sides }: { sides: readonly [Shown, Shown] }) {
  const copy = COMPARE.ratings
  const rated = sides.some((shown) => shown.side.ratings.count > 0)
  return (
    <Panel id="notas" title={copy.title} lead={rated ? copy.lead : copy.none}>
      {rated && (
        <HistogramPair
          caption={copy.caption(sides[0].name, sides[1].name)}
          series={[
            {
              person: label(sides[0]),
              counts: sides[0].side.ratings.buckets.map((b) => b.count),
            },
            {
              person: label(sides[1]),
              counts: sides[1].side.ratings.buckets.map((b) => b.count),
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
  // An empty list is one line, not a card that says only that (#1455).
  if (films.length === 0)
    return (
      <p id={id} className="text-meta text-ink-2">
        {COMPARE.emptyLine(copy.title, none)}
      </p>
    )
  return (
    <Panel
      id={id}
      title={copy.title}
      aside={String(films.length)}
      lead={copy.lead}
    >
      <div className="flex flex-col gap-sm">
        <FilmList films={films.slice(0, PREVIEW)} names={[mine, theirs]} />
        {films.length > PREVIEW && (
          <ShowAll count={films.length}>
            <FilmList films={films.slice(PREVIEW)} names={[mine, theirs]} />
          </ShowAll>
        )}
      </div>
    </Panel>
  )
}

function FilmList({
  films,
  names: [mine, theirs],
}: {
  films: readonly CompatibilityFilm[]
  names: readonly [string, string]
}) {
  return (
    <ul className="flex flex-col gap-2xs">
      {films.map((film) => (
        <li key={film.filmId} className="flex flex-wrap gap-x-sm">
          <span>{COMPARE.film(film.title, film.year)}</span>
          <Meta
            parts={[COMPARE.ratingsOf(mine, film.mine, theirs, film.theirs)]}
          />
        </li>
      ))}
    </ul>
  )
}

type Part = (typeof COMPARE.sections)[number]['part']

/** A row of a paired section: the label and each one's share of her
 * films, 0 to 1; null for a genre or director outside her most watched,
 * whose count the page does not have. */
interface PairRow {
  readonly label: string
  readonly shares: readonly [number | null, number | null]
}

/** The most rows a ranking shows, its biggest shares first. */
const MOST_ROWS = 10

/** A decade under this share of both one's films is left out (#1362): a
 * row of 0–1% says nothing. */
const MIN_DECADE_SHARE = 0.02

/** Her films' share that `films` is, 0 to 1. */
const shareOf = (side: CompareSide, films: number) =>
  side.films > 0 ? films / side.films : 0

const decadeShare = (side: CompareSide, decade: number) =>
  shareOf(side, side.decades.find((d) => d.decade === decade)?.films ?? 0)

/** Null for a label outside her most watched. */
const rankedShare = (
  side: CompareSide,
  part: Exclude<Part, 'decades'>,
  text: string,
) => {
  const found = side[part].mostWatched.find((m) => m.label === text)
  return found === undefined ? null : shareOf(side, found.films)
}

/** Both sides' rows of a section, on the same scale (#1233): the share of
 * each one's films, so a Pessoa with fifty times the films does not drown
 * the other. Decades oldest first, without those under 2% of both;
 * genres and directors by the bigger share of the two, then the sum of
 * both, then the name (#1362). */
const rowsOf = (
  sides: readonly [CompareSide, CompareSide],
  part: Part,
): readonly PairRow[] => {
  if (part === 'decades') {
    const decades = [
      ...new Set(sides.flatMap((s) => s.decades.map((d) => d.decade))),
    ].sort((x, y) => x - y)
    return decades
      .map((decade): PairRow => ({
        label: String(decade),
        shares: [decadeShare(sides[0], decade), decadeShare(sides[1], decade)],
      }))
      .filter((row) => row.shares.some((v) => (v ?? 0) >= MIN_DECADE_SHARE))
  }
  const labels = [
    ...new Set(sides.flatMap((s) => s[part].mostWatched.map((m) => m.label))),
  ]
  const rows = labels.map((text): PairRow => ({
    label: text,
    shares: [
      rankedShare(sides[0], part, text),
      rankedShare(sides[1], part, text),
    ],
  }))
  const top = (row: PairRow) => Math.max(...row.shares.map((v) => v ?? 0))
  const sum = (row: PairRow) =>
    row.shares.reduce<number>((a, v) => a + (v ?? 0), 0)
  return rows
    .sort(
      (x, y) =>
        top(y) - top(x) ||
        sum(y) - sum(x) ||
        x.label.localeCompare(y.label, 'pt-BR'),
    )
    .slice(0, MOST_ROWS)
}

/** A share from which a row says something about her films. */
const NOTABLE_SHARE = 0.1

/** Whether a section has something to show (#1428): a row of 10% or more
 * of someone's films, and not every share the same. Six directors at 6%
 * each filled the width with bars that said nothing. */
const standsOut = (rows: readonly PairRow[]) => {
  const shares = rows.flatMap((row) =>
    row.shares.filter((v): v is number => v !== null),
  )
  return shares.some((v) => v >= NOTABLE_SHARE) && new Set(shares).size > 1
}

/** A section with both on one list and one scale: a row per genre,
 * decade or director, a bar for each in her colour with her initial. */
function Paired({
  id,
  title,
  sides,
  rows,
}: {
  id: string
  title: string
  sides: readonly [Shown, Shown]
  rows: readonly PairRow[]
}) {
  const max = Math.max(
    0,
    ...rows.flatMap((row) => row.shares.map((v) => v ?? 0)),
  )
  return (
    <Panel id={id} title={title} lead={COMPARE.shareLead}>
      <div className="flex flex-col gap-md">
        <Legend sides={sides} />
        <PairRows
          caption={COMPARE.caption(title)}
          sides={sides}
          rows={rows.slice(0, PREVIEW)}
          max={max}
        />
        {rows.length > PREVIEW && (
          <ShowAll count={rows.length}>
            <PairRows
              caption={STATS.restCaption(COMPARE.caption(title))}
              sides={sides}
              rows={rows.slice(PREVIEW)}
              max={max}
              start={PREVIEW + 1}
            />
          </ShowAll>
        )}
      </div>
    </Panel>
  )
}

/** Rows of a paired section, on the section's scale `max`; `start`
 * numbers the rest under "Ver todos" after the first ones. */
function PairRows({
  caption,
  sides,
  rows,
  max,
  start,
}: {
  caption: string
  sides: readonly [Shown, Shown]
  rows: readonly PairRow[]
  max: number
  start?: number
}) {
  return (
    <ol
      aria-label={caption}
      data-chart
      start={start}
      className="flex flex-col gap-md"
    >
      {rows.map((row) => (
        <li
          key={row.label}
          className="grid gap-2xs sm:grid-cols-[minmax(0,12rem)_1fr] sm:items-center sm:gap-md"
        >
          <span className="min-w-0 truncate text-body text-ink">
            {row.label}
          </span>
          <span className="flex min-w-0 flex-col gap-2xs">
            {sides.map((shown, index) => (
              <ShareBar
                key={shown.side.person}
                shown={shown}
                share={row.shares[index] ?? null}
                max={max}
              />
            ))}
          </span>
        </li>
      ))}
    </ol>
  )
}

/** Who each colour is, once above the rows. */
function Legend({ sides }: { sides: readonly [Shown, Shown] }) {
  return (
    <ul
      aria-hidden="true"
      className="flex flex-wrap gap-md text-meta text-ink-2"
    >
      {sides.map((shown) => (
        <li key={shown.side.person} className="flex items-center gap-2xs">
          <Avatar person={shown} />
          {capitalized(shown.name)}
        </li>
      ))}
    </ul>
  )
}

/** One side's bar in a row: her initial, the bar on the section's scale
 * and her share; the one empty mark, a dash, for a decade without her
 * films as for a label outside her most watched (#1455). */
function ShareBar({
  shown,
  share,
  max,
}: {
  shown: Shown
  share: number | null
  max: number
}) {
  return (
    <span className="grid grid-cols-[1ch_1fr_4ch] items-center gap-xs">
      <span
        aria-hidden="true"
        className="text-caption font-semibold text-ink-2"
      >
        {shown.initial}
      </span>
      <Bar
        share={share === null || max === 0 ? 0 : share / max}
        color={shown.color}
      />
      <span className="text-right text-meta text-ink tabular-nums">
        <span className="sr-only">{capitalized(shown.name)}: </span>
        {share === null || share === 0 ? (
          <>
            <span aria-hidden="true">{COMPARE.emptyMark}</span>
            <span className="sr-only">
              {share === null ? COMPARE.outside : COMPARE.noFilm}
            </span>
          </>
        ) : (
          COMPARE.share(share)
        )}
      </span>
    </span>
  )
}
