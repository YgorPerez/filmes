import type { FilmPageViewer } from '@filmes/engine'
import { EvidenceLine, EvidenceKey } from './ds/film-header'
import { ownSourceText } from './account-labels'
import {
  BREAKDOWN,
  type PredictionBreakdownView,
  breakdownLines,
} from '@filmes/finder/title-page'
import { useContext, useId } from 'react'
import { whyTitle, FILM_PAGE } from './film-declared'
import { SECTION_IDS, SECTION_SCROLL } from './film-sections'
import { EloGroups } from './film-evidence'
import { PredictionBreakdownLoader } from './film-loaders'

function Line({ line }: { line: FilmPageViewer['lines'][number] }) {
  return (
    <EvidenceLine
      strength={line.strength}
      against={line.against}
      source={ownSourceText(line.source)}
      details={line.details}
      sourceText={ownSourceText}
    >
      {line.text}
    </EvidenceLine>
  )
}

const lineKey = (line: FilmPageViewer['lines'][number]) =>
  `${line.text}:${line.source ?? ''}`

/** "Por que": her Nota prevista with how many back it, and every Evidência line, grouped by elo (#1591): the
 * lines through no elo first, then "Elenco · 2" and the others, each folding its rest in a `<details>` (#1086): every line is still there, as "Página do filme" (#472) asks. */
export function WhyLines({
  viewer,
  breakdown,
}: {
  viewer: FilmPageViewer
  /** How her Nota prevista came about (#2153), from the page's view model. */
  breakdown?: PredictionBreakdownView
}) {
  const id = useId()
  const { lines } = viewer
  const title = whyTitle(viewer)
  // Where the page explains it from the names (the Cartaz, the Link da
  // Sessão), the fold would say it twice.
  const explained = useContext(PredictionBreakdownLoader) !== null
  return (
    <section
      id={SECTION_IDS.why}
      aria-labelledby={id}
      className={`flex flex-col gap-3 ${SECTION_SCROLL}`}
    >
      <div className="flex flex-col gap-1">
        <h2 id={id} className="text-title-m">
          {title}
        </h2>
        {viewer.predicted && (
          <p className="text-caption text-fg-2">
            {FILM_PAGE.predicted(
              viewer.predicted.value,
              viewer.predicted.raters,
              viewer.predicted.confidence,
            )}
          </p>
        )}
      </div>
      {breakdown && !explained && <TitleBreakdown breakdown={breakdown} />}
      {lines.length > 0 && (
        <>
          <EvidenceKey />
          <EloGroups
            lines={lines}
            label={title}
            render={(line) => <Line key={lineKey(line)} line={line} />}
          />
        </>
      )}
    </section>
  )
}

/** "Como chegamos nisso" under her Nota prevista, folded (#2153): the
 * sentences the phone and the TV say too. */
function TitleBreakdown({ breakdown }: { breakdown: PredictionBreakdownView }) {
  return (
    <details className="group text-evidence">
      <summary className="cursor-pointer text-meta text-fg-2">
        {BREAKDOWN.title}
      </summary>
      <ul className="mt-xs flex flex-col gap-xs border-l-2 border-rule pl-md tabular-nums">
        {breakdownLines(breakdown).map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
    </details>
  )
}
