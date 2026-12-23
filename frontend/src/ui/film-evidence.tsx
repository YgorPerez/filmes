import { useContext, useState, useId, type ReactNode } from 'react'
import {
  PredictionBreakdownLoader,
  type LoadPredictionBreakdown,
} from './film-loaders'
import {
  BREAKDOWN as TITLE_BREAKDOWN,
  breakdownLines,
} from '@filmes/finder/title-page'
import type {
  PredictionBreakdown,
  BillboardPerson,
  BillboardLine,
  BillboardPrediction,
} from '@filmes/engine'
import { PendingLine } from './ds/button'
import { PredictedStars } from './reaction-line'
import { sureness } from './ds/nota'
import { starsLabel } from '@filmes/finder/stars'
import { BILLBOARD } from './billboard-lines'
import {
  StrengthMark,
  EvidenceText,
  AgainstMark,
  EvidenceDetails,
} from './ds/film-header'
import { sessionSourceText } from './account-labels'
import { Hint } from './ds/page-head'
import { type LineLink, lineLink } from '@filmes/engine/line-link'
import { InlineIcon } from './ds/icons'

/** The loader the page gave, or null. */
const usePredictionBreakdownLoader = () => useContext(PredictionBreakdownLoader)

const BREAKDOWN = {
  title: TITLE_BREAKDOWN.title,
  /** Once, at the end of the "previsto" line whose names open the panel (#1349): before, "(como?)" followed each name. */
  how: 'como chegamos nisso?',
  /** After it, where it is said (the Cartaz's first card, #1405). */
  tap: 'Toque no nome.',
  open: (who: string, value: string) => `${who} ${value}: como chegamos nisso`,
  none: TITLE_BREAKDOWN.none,
  loading: 'Carregando…',
  failed: 'Não deu para carregar a conta agora.',
} as const

/** The panel's lines, for a breakdown already loaded. `who` is "Você" or her name. */
function PredictionBreakdownPanel({
  breakdown,
  who,
}: {
  breakdown: PredictionBreakdown
  who: string
}) {
  const { prediction } = breakdown
  return (
    <div className="flex flex-col gap-xs border-l-2 border-rule pl-md">
      <p className="font-display text-label text-ink-2 uppercase">
        {BREAKDOWN.title}
      </p>
      {prediction === null ? (
        <p className="text-evidence text-ink-2">{BREAKDOWN.none}</p>
      ) : (
        <ul className="flex flex-col gap-xs text-evidence tabular-nums">
          {breakdownLines(breakdown, who).map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      )}
    </div>
  )
}

type Loaded =
  | { state: 'loading' | 'failed' }
  | { state: 'done'; breakdown: PredictionBreakdown }

/** Which Presente's panel is open and what it loaded: one at a time, a
 * second tap on her name closes it. Loads when it opens, from the tap. */
function useBreakdown(load: LoadPredictionBreakdown | null) {
  const [shown, setShown] = useState<{
    person: string
    loaded: Loaded
  } | null>(null)
  const toggle = (person: string, film: string) => {
    if (load === null) return
    if (shown?.person === person) {
      setShown(null)
      return
    }
    setShown({ person, loaded: { state: 'loading' } })
    const settle = (loaded: Loaded) =>
      setShown((now) => (now?.person === person ? { person, loaded } : now))
    load(person, film).then(
      (breakdown) =>
        settle(breakdown ? { state: 'done', breakdown } : { state: 'failed' }),
      () => settle({ state: 'failed' }),
    )
  }
  return { shown, toggle }
}

/** The open panel: loading, failed, or the breakdown. */
function BreakdownSection({
  loaded,
  who,
  id,
}: {
  loaded: Loaded
  who: string
  /** For the name that opens it (`aria-controls`). */
  id: string
}) {
  return (
    <div id={id}>
      {loaded.state === 'done' ? (
        <PredictionBreakdownPanel breakdown={loaded.breakdown} who={who} />
      ) : (
        <p role="status" className="text-meta text-ink-2">
          {loaded.state === 'failed' ? (
            BREAKDOWN.failed
          ) : (
            <PendingLine label={BREAKDOWN.loading} />
          )}
        </p>
      )}
    </div>
  )
}

/** One Presente's Nota prevista on the line. */
type PredictedEntry = {
  slug: string
  /** "Você" or her name. */
  label: string
  /** 1 to 10. */
  value: number
  /** How sure it is, 0 to 1 (#1702). */
  confidence?: number
}

/** The "previsto" line where each name opens her panel below it: "previsto · Você ★ 4 · Iara ★ 3,5 · como chegamos nisso?
 * Toque no nome.", the last sentence on the Cartaz's first card only (#1405). The number is the app's reading, in the aisle
 * light's ink, outside the button (mark-ink never on a button); the invitation is said once, at the end (#1349). */
function ExplainedPredicted({
  title,
  entries,
  film,
  load,
  invite = true,
}: {
  title: string
  entries: readonly PredictedEntry[]
  film: string
  load: LoadPredictionBreakdown
  /** Ends in "Toque no nome."; on the Cartaz, the first card only (#1405). */
  invite?: boolean
}) {
  const { shown, toggle } = useBreakdown(load)
  const panel = useId()
  const open = entries.find((e) => e.slug === shown?.person)
  return (
    <div className="flex flex-col gap-sm">
      <p className="text-meta text-ink-2 tabular-nums">
        {title}
        {entries.map((entry) => (
          <span key={entry.slug}>
            {' · '}
            <button
              type="button"
              aria-expanded={shown?.person === entry.slug}
              aria-controls={shown?.person === entry.slug ? panel : undefined}
              aria-label={BREAKDOWN.open(
                entry.label,
                starsLabel(entry.value) + sureness(entry.confidence),
              )}
              onClick={() => toggle(entry.slug, film)}
              className="relative inline-flex min-h-6 cursor-pointer items-center underline decoration-dotted underline-offset-2 after:absolute after:top-1/2 after:left-1/2 after:h-touch after:w-[max(100%,44px)] after:-translate-1/2 after:content-['']"
            >
              {entry.label}
            </button>{' '}
            <span aria-hidden="true">
              <PredictedStars
                who={entry.label}
                value={entry.value}
                confidence={entry.confidence}
              />
            </span>
          </span>
        ))}
        <span aria-hidden="true">
          {' · '}
          {BREAKDOWN.how}
          {invite && ` ${BREAKDOWN.tap}`}
        </span>
      </p>
      {shown && open && (
        <BreakdownSection loaded={shown.loaded} who={open.label} id={panel} />
      )}
    </div>
  )
}

// The pieces of "Por que" that the Cartaz card and the film's sheet both show: one line of Evidência and the Nota prevista
// line. Their own module, so the card and the sheet do not import each other.

/** Their names as the Cartaz says them: the Dono who looks is "Você" (#277). */
const namesOf = (people: readonly BillboardPerson[]) => BILLBOARD.names(people)

/** One line of "Por que": the Força, then whose it is and the engine's text, with the Fonte below. A line against the film
 * (a Já visto) says "pesa contra" after it, never read as a reason to like it (#272). */
export function BillboardEvidence({
  line,
  people,
}: {
  line: BillboardLine
  people: ReadonlyMap<string, BillboardPerson>
}) {
  const who = line.people.flatMap((slug) => people.get(slug) ?? [])
  return (
    <li className="grid grid-cols-[max-content_minmax(0,1fr)] gap-md text-body-m wrap-anywhere">
      <span className="flex h-lh items-center">
        <StrengthMark strength={line.strength} against={line.against} />
      </span>
      <span>
        {who.length > 0 && (
          <>
            <span className="font-semibold">{namesOf(who)}:</span>{' '}
          </>
        )}
        <EvidenceText text={line.text} />
        {line.against && (
          <>
            {' '}
            <AgainstMark />
          </>
        )}
        {line.source && (
          <span className="block text-caption text-fg-2">
            {sessionSourceText(line.source)}
          </span>
        )}
        {line.details && line.details.length > 0 && (
          <EvidenceDetails
            details={line.details}
            sourceText={sessionSourceText}
          />
        )}
      </span>
    </li>
  )
}

type PredictedProps = {
  ratings: readonly BillboardPrediction[]
  people: readonly BillboardPerson[]
  /** The film's id, for the breakdown. */
  film?: string
  /** The names open "Como chegamos nisso" where the page gives a loader;
   * the Cartaz card's line is plain, its sheet explains (#1644). */
  explain?: boolean
}

/** Each Presente's Nota prevista, in the people's order, under the title of "Por que": "previsto · Ana ★ 4 (84%) · Iara ★ 3,5
 * (60%)", the numbers in the aisle light's ink, each with how sure it is when the version kept its spread (#1702). Her name
 * carries the hint of how many taste neighbours back it, when the version kept it; where the page gives a loader (#651), it
 * opens "Como chegamos nisso" instead, unless `explain` is off (the Cartaz card, #1644). A Presente with no Nota prevista is
 * left out of the line (#263), and with nobody to name there is no line (#1349): "ninguém de gosto parecido viu ainda" on
 * every card said nothing. */
export function Predicted({
  ratings,
  people,
  film,
  explain = true,
}: PredictedProps) {
  const { card } = BILLBOARD
  const load = usePredictionBreakdownLoader()
  const predicted = new Map(ratings.map((p) => [p.person, p]))
  const shown = people.flatMap((person) => {
    const rating = predicted.get(person.slug)
    return rating ? [{ person, rating }] : []
  })
  if (shown.length === 0) return null
  if (explain && load !== null && film !== undefined)
    return (
      <ExplainedPredicted
        title={card.predicted}
        entries={shown.map(({ person, rating }) => ({
          slug: person.slug,
          label: person.label,
          value: rating.value,
          ...(rating.confidence !== undefined && {
            confidence: rating.confidence,
          }),
        }))}
        film={film}
        load={load}
      />
    )
  return (
    <p className="text-caption text-fg-2 tabular-nums">
      {card.predicted}
      {shown.map(({ person, rating }) => {
        const hint =
          rating.raters === undefined ? null : card.predictedHint(rating.raters)
        return (
          <span key={person.slug}>
            {' · '}
            {hint === null ? (
              person.label
            ) : (
              <Hint label={card.predictedLabel(person.label, hint)} hint={hint}>
                {person.label}
              </Hint>
            )}{' '}
            <PredictedStars
              who={person.label}
              value={rating.value}
              confidence={rating.confidence}
            />
          </span>
        )
      })}
    </p>
  )
}

/** How many lines through no elo show before their fold. */
const LOOSE_SHOWN = 3

/** How many lines of an elo show before its fold. */
const ELO_SHOWN = 2

type EloLine = {
  readonly text: string
  readonly details?: ReadonlyArray<{ readonly text: string }>
}

/** The lines through no elo first, in their order, then one group per elo, in the order of its strongest line (#1591). */
function byElo<L extends EloLine>(lines: readonly L[]) {
  const loose: L[] = []
  const groups = new Map<LineLink, L[]>()
  for (const line of lines) {
    const link = lineLink(line)
    if (link === null) loose.push(line)
    else groups.set(link, [...(groups.get(link) ?? []), line])
  }
  return { loose, groups: [...groups] }
}

/** A fold of lines past the first ones: "Mais 2 em elenco". */
function MoreLines({
  label,
  children,
}: {
  label: string
  children: ReactNode
}) {
  return (
    <details className="group/more flex flex-col">
      <summary className="flex min-h-touch cursor-pointer list-none items-center gap-sm text-control-s text-fg select-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink [&::-webkit-details-marker]:hidden">
        <InlineIcon
          name="chevron"
          className="size-4 shrink-0 text-fg-2 transition-[rotate] group-open/more:rotate-180 motion-reduce:transition-none"
        />
        {label}
      </summary>
      <ul aria-label={label} className="mt-xs flex flex-col gap-2.25">
        {children}
      </ul>
    </details>
  )
}

/** A film's lines grouped by elo (#1591): the lines through no elo (the neighbours, a Declarado, a Já visto) first, the
 * strongest few with the rest folded, then one group per elo, "Elenco · 2", each folding past its first two. `render` draws
 * a line as an `<li>`; `after` goes last in the loose list (who has no Fato). */
export function EloGroups<L extends EloLine>({
  lines,
  label,
  render,
  after,
}: {
  lines: readonly L[]
  /** The list's name for a screen reader. */
  label: string
  render: (line: L) => ReactNode
  after?: ReactNode
}) {
  const { loose, groups } = byElo(lines)
  const base = useId()
  return (
    <div className="flex flex-col gap-md">
      {(loose.length > 0 || after) && (
        <div className="flex flex-col">
          <ul aria-label={label} className="flex flex-col gap-2.25">
            {loose.slice(0, LOOSE_SHOWN).map(render)}
            {after}
          </ul>
          {loose.length > LOOSE_SHOWN && (
            <MoreLines label={BILLBOARD.more(loose.length - LOOSE_SHOWN)}>
              {loose.slice(LOOSE_SHOWN).map(render)}
            </MoreLines>
          )}
        </div>
      )}
      {groups.map(([link, its]) => {
        const name = BILLBOARD.elo[link]
        const id = `${base}-${link}`
        return (
          <div key={link} className="flex flex-col gap-xs">
            <p id={id} className="text-control-s font-semibold text-fg-2">
              {BILLBOARD.eloCount(name, its.length)}
            </p>
            <ul aria-labelledby={id} className="flex flex-col gap-2.25">
              {its.slice(0, ELO_SHOWN).map(render)}
            </ul>
            {its.length > ELO_SHOWN && (
              <MoreLines
                label={BILLBOARD.eloMore(its.length - ELO_SHOWN, name)}
              >
                {its.slice(ELO_SHOWN).map(render)}
              </MoreLines>
            )}
          </div>
        )
      })}
    </div>
  )
}
