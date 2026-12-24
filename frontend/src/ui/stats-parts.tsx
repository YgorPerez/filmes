import { Button } from './ds/button'
import { useId, useState, type ReactNode } from 'react'
import type { StatsPerson } from '@filmes/finder/stats-page'
import {
  type StatsLine,
  type StatsPart,
  type StatsPartsPage,
  type StatsWhole,
} from '@filmes/finder/stats-parts'
import { STATS_PAGE } from '@filmes/finder/stats-page'
import { Avatar } from './ds/avatar'
import { cx } from './ds/cx'
import { Icon } from './ds/icons'
import { personFill } from './ds/person-fill'
import { useKeptChoice } from './kept-choice'
import { AllEntries, Behind, SeeAll } from './stats-behind'
import { Chart, Counts, SIDE_BY_SIDE, Time } from './stats-opening'
import type { StatsSource } from './stats-titles'

// The pages about several Pessoas and the Retrospectivas (#3196, spec #3166, D26): a group's and a Casa's Estatísticas,
// Comparar o gosto and the year of each. What is on a page, its order and its words come from
// `packages/finder/stats-parts.ts`, which the app reads too; this file only draws it, with the charts and the tap of
// the Estatísticas.

/** A page of parts, whole. */
export function StatsParts({
  page,
  source,
}: {
  page: StatsPartsPage
  source: StatsSource
}) {
  const { hero, counts, note, people } = page
  return (
    <>
      <div className="flex min-w-0 flex-col gap-2">
        {hero && (
          <Time
            time={hero}
            source={source}
            of={hero.of}
            caption={hero.caption}
          />
        )}
        <Counts label={STATS_PAGE.counts} counts={counts} source={source} />
        {note !== null && <p className="text-caption text-fg-2">{note}</p>}
        {people.length > 0 && <People people={people} />}
      </div>
      <PartsGrid parts={page.parts} source={source} />
    </>
  )
}

/** Whose page it is: each colour with its name. */
function People({ people }: { people: readonly StatsPerson[] }) {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1.5 pt-1 font-ui text-body-m text-fg">
      {people.map((person) => (
        <li key={person.key} className="flex items-center gap-1.5">
          <Avatar person={person} named />
          {person.name}
        </li>
      ))}
    </ul>
  )
}

/** The parts two to a line on a wide page; the last of an odd number takes
 * the whole of its own. */
export function PartsGrid({
  parts,
  source,
}: {
  parts: readonly StatsPart[]
  source: StatsSource
}) {
  if (parts.length === 0) return null
  return (
    <div
      className={cx(
        SIDE_BY_SIDE,
        'min-[900px]:[&>*:last-child:nth-child(odd)]:col-span-2',
      )}
    >
      <Parts parts={parts} source={source} />
    </div>
  )
}

/** The parts, each in its place of the grid. */
function Parts({
  parts,
  source,
}: {
  parts: readonly StatsPart[]
  source: StatsSource
}) {
  return parts.map((part) =>
    part.part === 'chart' ? (
      <Chart key={part.id} id={part.id} chart={part.chart} source={source} />
    ) : (
      <Section key={part.id} part={part} source={source} />
    ),
  )
}

function Section({
  part,
  source,
}: {
  part: Exclude<StatsPart, { part: 'chart' }>
  source: StatsSource
}) {
  const titleId = useId()
  const head = (
    <div className="flex min-w-0 flex-col gap-1">
      <h2 id={titleId} className="text-title-m text-fg">
        {part.title}
      </h2>
      {part.lead !== null && (
        <p className="text-caption text-fg-2">{part.lead}</p>
      )}
    </div>
  )
  return (
    <section
      id={part.id}
      aria-labelledby={titleId}
      className="flex min-w-0 scroll-mt-4 flex-col gap-3"
    >
      {part.part === 'words' && head}
      {part.part === 'shelf' && (
        <Shelf part={part} head={head} source={source} />
      )}
      {part.part === 'lines' && (
        <LinesPart part={part} head={head} source={source} />
      )}
    </section>
  )
}

function Shelf({
  part,
  head,
  source,
}: {
  part: Extract<StatsPart, { part: 'shelf' }>
  head: ReactNode
  source: StatsSource
}) {
  // What a row says of itself, when its title does not say it all.
  const apart = part.caption !== part.title
  return (
    <>
      {apart && head}
      <Behind
        source={source}
        of={part.of}
        caption={part.caption}
        head={apart ? undefined : head}
      />
    </>
  )
}

function LinesPart({
  part,
  head,
  source,
}: {
  part: Extract<StatsPart, { part: 'lines' }>
  head: ReactNode
  source: StatsSource
}) {
  const first = part.all?.[0]
  return (
    <>
      {first ? (
        <EachWhole part={part} first={first} head={head} source={source} />
      ) : (
        head
      )}
      <Lines part={part} source={source} />
      {part.note !== null && (
        <p className="text-caption text-fg-2">{part.note}</p>
      )}
    </>
  )
}

/** The title of lines that are the first of each Pessoa's list, and "Ver
 * todos" beside it. */
function EachWhole({
  part: { title, all },
  first,
  head,
  source,
}: {
  part: Extract<StatsPart, { part: 'lines' }>
  first: StatsWhole
  head: ReactNode
  source: StatsSource
}) {
  const [open, setOpen] = useState(false)
  return (
    <div className="flex min-h-11 items-center justify-between gap-3">
      {head}
      <SeeAll of={title} onAll={() => setOpen(true)} />
      <AllEntries
        source={source}
        of={first.of}
        each={all}
        order="watched"
        title={title}
        open={open}
        onClose={() => setOpen(false)}
      />
    </div>
  )
}

/** Lines with their bars: the first that opens titles is open. */
function Lines({
  part: { id, caption, lines },
  source,
}: {
  part: Extract<StatsPart, { part: 'lines' }>
  source: StatsSource
}) {
  /** Null while she chose none; empty once she closed what was open. */
  const [picked, pick] = useKeptChoice<string | null>(id, null)
  const opens = lines.filter(({ behind }) => behind.length > 0)
  const open = picked ?? opens[0]?.id
  return (
    <ul aria-label={caption} data-chart className="flex flex-col">
      {lines.map((line) => (
        <li key={line.id} className="border-b border-line">
          {line.behind.length === 0 ? (
            <div role="group" aria-label={line.caption} className={LINE}>
              <LineWords line={line} on={false} />
              {/* The place of the arrow the others have. */}
              {opens.length > 0 && <span className="w-[18px] shrink-0" />}
            </div>
          ) : (
            <Button
              variant="row"
              aria-label={line.caption}
              aria-expanded={line.id === open}
              onClick={() => pick(line.id === open ? '' : line.id)}
            >
              <LineWords line={line} on={line.id === open} />
              <Icon
                name="chevronDown"
                size={18}
                className={cx(
                  'shrink-0 text-fg-2',
                  line.id === open && 'rotate-180',
                )}
              />
            </Button>
          )}
          {line.id === open && (
            <div className="pb-3">
              {line.behind.map(({ of, caption: name }) => (
                <Behind
                  key={of}
                  source={source}
                  of={of}
                  caption={name}
                  shown={line.behind.length === 1 ? null : name}
                />
              ))}
            </div>
          )}
        </li>
      ))}
    </ul>
  )
}

const LINE =
  'flex min-h-14 w-full min-w-0 items-center gap-3 py-2 text-left font-ui text-fg'

/** A line's avatars, name, value and bars; its name says them all to a
 * screen reader. */
function LineWords({ line, on }: { line: StatsLine; on: boolean }) {
  const { people, name, value, bars } = line
  return (
    <span aria-hidden="true" className="flex min-w-0 flex-1 items-center gap-3">
      {people.length > 0 && (
        <span className="flex shrink-0 -space-x-1.5">
          {people.map((person) => (
            <Avatar key={person.key} person={person} named />
          ))}
        </span>
      )}
      <span className="flex min-w-0 flex-1 flex-col gap-1.5">
        <span className="flex flex-wrap items-baseline justify-between gap-x-3">
          <span
            className={cx(
              'min-w-0 wrap-anywhere text-control-m',
              on && 'font-bold',
            )}
          >
            {name}
          </span>
          {value !== null && (
            <span className="text-caption text-fg-2 tabular-nums">{value}</span>
          )}
        </span>
        {bars.map((bar, i) => (
          <LineBar key={bar.person?.key ?? i} bar={bar} on={on} />
        ))}
      </span>
    </span>
  )
}

function LineBar({ bar, on }: { bar: StatsLine['bars'][number]; on: boolean }) {
  const { person, share, said } = bar
  return (
    <span className="flex items-center gap-2">
      {said !== null && person && <Avatar person={person} named />}
      <span className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-line">
        <span
          className={cx(
            'block h-full rounded-full',
            person
              ? personFill(person.color)
              : on
                ? 'bg-brand-ink'
                : 'bg-line-strong',
          )}
          style={{ width: `${100 * share}%` }}
        />
      </span>
      {said !== null && (
        <span className="w-10 shrink-0 text-right text-caption tabular-nums">
          {said}
        </span>
      )}
    </span>
  )
}
