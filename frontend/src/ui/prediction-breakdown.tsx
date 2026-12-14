import type { PredictionBreakdown } from '@filmes/engine'
import { useId, useState } from 'react'
import type { LoadPredictionBreakdown } from './prediction-breakdown-loader'
import { PendingLine } from './ds/pending-line'
import { noteWithConfidence } from './ds/nota'

const plural = (n: number, one: string, many: string) =>
  `${n} ${n === 1 ? one : many}`

/** "8,1": one decimal, as the Cartaz writes a Nota prevista. */
const decimal = (n: number) =>
  n.toLocaleString('pt-BR', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  })

const isYou = (who: string) => who === 'Você'

/** Below this many raters, the taste neighbours give no Evidence and the
 * Nota prevista a low confidence (`MIN_TASTE_RATERS`, #1793). */
const FEW_RATERS = 3

const BREAKDOWN = {
  title: 'Como chegamos nisso',
  /** Once, at the end of the "previsto" line whose names open the panel
   * (#1349): before, "(como?)" followed each name. */
  how: 'como chegamos nisso?',
  /** After it, where it is said (the Cartaz's first card, #1405). */
  tap: 'Toque no nome.',
  open: (who: string, value: string) => `${who} ${value}: como chegamos nisso`,
  raters: (raters: number, neighbors: number) =>
    `${raters} de ${plural(neighbors, 'pessoa', 'pessoas')} de gosto parecido ${raters === 1 ? 'deu' : 'deram'} nota a este filme.`,
  spread: (
    who: string,
    raters: number,
    { min, median, max }: { min: number; median: number; max: number },
  ) => {
    const scale = isYou(who) ? 'Na sua escala' : `Na escala de ${who}`
    if (raters === 1) return `${scale}, ela daria ${decimal(min)}.`
    return min === max
      ? `${scale}, todas dariam ${decimal(min)}.`
      : `${scale}, dariam de ${decimal(min)} a ${decimal(max)}; no meio, ${decimal(median)}.`
  },
  shared: (who: string, raters: number, films: number) =>
    `${raters === 1 ? 'Ela tem' : 'Cada uma tem'} por volta de ${plural(Math.round(films), 'filme', 'filmes')} em comum com ${isYou(who) ? 'você' : who}.`,
  /** Below 3 raters (#1793), the Nota prevista still shows, less sure. */
  few: (raters: number) =>
    `Com ${raters === 1 ? 'uma pessoa só' : 'só duas pessoas'}, a confiança fica baixa: elas não dizem quanto as outras discordariam.`,
  steps: (raw: number, value: number) =>
    `Antes da Calibração: ${decimal(raw)} · depois: ${decimal(value)}`,
  calibration: (who: string, films: number, shift: number) => {
    const theirs = isYou(who) ? 'Seus vizinhos' : `Os vizinhos de ${who}`
    const than = isYou(who) ? 'você' : who
    if (films === 0)
      return `Sem filmes ${isYou(who) ? 'seus' : `de ${who}`} para comparar, fica a nota dos vizinhos.`
    if (shift <= -0.05)
      return `${theirs} dão notas mais altas que ${than}: descontamos ${decimal(-shift)}.`
    if (shift >= 0.05)
      return `${theirs} dão notas mais baixas que ${than}: somamos ${decimal(shift)}.`
    return `Com ${plural(films, 'filme', 'filmes')} para comparar, a Calibração não mexe nesta nota.`
  },
  /** How sure the Nota prevista is (#1702), and why: also how far the
   * prediction misses her own Notas (#1723). */
  confidence: (
    who: string,
    confidence: number,
    deviation: number,
    margin: number,
    residual = 0,
  ) =>
    `Confiança: ${Math.round(confidence * 100)}%. É a chance de ${isYou(who) ? 'a sua nota' : `a nota de ${who}`} ficar a até ${margin.toLocaleString('pt-BR')} ${margin === 1 ? 'ponto' : 'pontos'} desta: sobe com mais vizinhos e quando eles concordam (as notas deles variam ${decimal(deviation)} para cima ou para baixo)${residual > 0 ? ` e cai quando a previsão erra ${isYou(who) ? 'as suas notas' : `as notas de ${who}`} (nos filmes ${isYou(who) ? 'a que você deu nota' : 'a que deu nota'}, ela erra ${decimal(residual)} em média).` : '.'}`,
  /** The safe score (#1702), the order of Explorar's Nota prevista. */
  safe: (safe: number) =>
    `Nota segura: ${decimal(safe)}, a prevista descontada a dúvida. É a ordem pela Nota prevista no Explorar.`,
  none: 'Hoje não há vizinhos de gosto que bastem para explicar esta nota.',
  loading: 'Carregando…',
  failed: 'Não deu para carregar a conta agora.',
} as const

// "Como chegamos nisso" (#651): how a Presente's Nota prevista came about,
// under the "previsto" line of the Cartaz's card and of the film sheet.
// How many taste neighbours rated the film, where they sit on her scale,
// the films they share with her, the number before and after the
// Calibração, with what it does for her, and how sure the number is, with
// its safe score (#1702). The neighbours are anonymous.
// Loaded when a name opens the panel: the engine stores none of it.

/** The panel's lines, for a breakdown already loaded. `who` is "Você"
 * or her name. */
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
          <li>{BREAKDOWN.raters(breakdown.raters, breakdown.neighbors)}</li>
          <li>{BREAKDOWN.spread(who, breakdown.raters, prediction.spread)}</li>
          <li>
            {BREAKDOWN.shared(who, breakdown.raters, prediction.sharedFilms)}
          </li>
          {breakdown.raters < FEW_RATERS && (
            <li>{BREAKDOWN.few(breakdown.raters)}</li>
          )}
          <li>{BREAKDOWN.steps(prediction.raw, prediction.value)}</li>
          <li>
            {BREAKDOWN.calibration(
              who,
              prediction.calibration.films,
              prediction.calibration.shift,
            )}
          </li>
          <li>
            {BREAKDOWN.confidence(
              who,
              prediction.confidence.value,
              prediction.confidence.deviation,
              prediction.confidence.margin,
              prediction.confidence.residual,
            )}
          </li>
          <li>{BREAKDOWN.safe(prediction.confidence.safe)}</li>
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
  /** "8,3". */
  text: string
  /** How sure it is, 0 to 1 (#1702): "8,3 (84%)". */
  confidence?: number
}

const shownText = (entry: PredictedEntry) =>
  noteWithConfidence(entry.text, entry.confidence)

/** The "previsto" line where each name opens her panel below it: "previsto
 * · Você 8,3 · Iara 7,1 · como chegamos nisso? Toque no nome.", the last sentence on the
 * Cartaz's first card only (#1405). The
 * number is the app's reading, in the aisle light's ink, outside the
 * button (mark-ink never on a button); the invitation is said once, at the
 * end (#1349). */
export function ExplainedPredicted({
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
  /** Ends in "Toque no nome."; on the Cartaz, the first card only
   * (#1405). */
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
              aria-label={BREAKDOWN.open(entry.label, shownText(entry))}
              onClick={() => toggle(entry.slug, film)}
              className="relative inline-flex min-h-6 cursor-pointer items-center underline decoration-dotted underline-offset-2 after:absolute after:top-1/2 after:left-1/2 after:h-touch after:w-[max(100%,44px)] after:-translate-1/2 after:content-['']"
            >
              {entry.label}
            </button>{' '}
            <span aria-hidden="true" className="font-semibold text-mark-ink">
              {shownText(entry)}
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
