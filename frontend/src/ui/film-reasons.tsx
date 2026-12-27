import type { FilmPageViewer } from '@filmes/engine'
import {
  BREAKDOWN,
  TITLE_PAGE,
  type PredictionBreakdownView,
  breakdownLines,
} from '@filmes/finder/title-page'
import { useContext, useId } from 'react'
import { FILM_PAGE, viewerReasons } from './film-declared'
import { SECTION_IDS } from './film-sections'
import { PredictionBreakdownLoader } from './film-loaders'
import { TitleReasons } from './title-reasons'

/** "Por que": her reasons for the title and against it (#3825), then her Nota
 * prevista with how many back it. A side with no reason has no section. */
export function WhyLines({
  viewer,
  breakdown,
}: {
  viewer: FilmPageViewer
  /** How her Nota prevista came about (#2153), from the page's view model. */
  breakdown?: PredictionBreakdownView
}) {
  return (
    <div id={SECTION_IDS.why} className="flex flex-col gap-section">
      <TitleReasons sections={viewerReasons(viewer)} />
      {viewer.predicted && (
        <Predicted predicted={viewer.predicted} breakdown={breakdown} />
      )}
    </div>
  )
}

function Predicted({
  predicted: { value, raters, confidence },
  breakdown,
}: {
  predicted: NonNullable<FilmPageViewer['predicted']>
  breakdown: PredictionBreakdownView | undefined
}) {
  const id = useId()
  // Where the page explains it from the names (the Cartaz, the Link da
  // Sessão), the fold would say it twice.
  const explained = useContext(PredictionBreakdownLoader) !== null
  return (
    <section aria-labelledby={id} className="flex flex-col gap-2">
      <h2 id={id} className="text-title-m">
        {TITLE_PAGE.predicted}
      </h2>
      <p className="text-caption text-fg-2">
        {FILM_PAGE.predicted(value, raters, confidence)}
      </p>
      {breakdown && !explained && <TitleBreakdown breakdown={breakdown} />}
    </section>
  )
}

/** "Como chegamos nisso" under her Nota prevista, folded (#2153): the
 * sentences the phone and the TV say too. */
function TitleBreakdown({ breakdown }: { breakdown: PredictionBreakdownView }) {
  return (
    <details className="group text-body-m">
      <summary className="cursor-pointer text-caption text-fg-2">
        {BREAKDOWN.title}
      </summary>
      <ul className="mt-1.5 flex flex-col gap-1.5 border-l-2 border-line pl-2.5 tabular-nums">
        {breakdownLines(breakdown).map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
    </details>
  )
}
