import type { Billboard as BillboardModel } from '@filmes/engine'
import {
  childLimitOf,
  isSetupWarning,
  plainWarnings,
} from '#/content/plain-warning'
import { Notice } from './ds/notice'
import { BILLBOARD } from './billboard.copy'

/** The strip at the top of the Cartaz: the Falta [shortfall] (#357), when
 * fewer films passed than asked or a Restrição was relaxed to fill the list
 * ("Acabaram os parecidos com Home Alone; entraram 3 de antes de 1990"),
 * and then the Recomendação's warnings, each once (#550): a Veto the
 * request lifted, a Clima outside the vocabulary, a source without its key.
 * Nothing without either, or once the Session is closed. A source with
 * no key is said in plain words, without its variable (#1036); OMDb's,
 * in a Session with a child, as the child's rule (#1094).
 *
 * The Falta is an `alert` notice (#1229): the request's label above still
 * says what was asked, and the list does not match it. When a card came
 * in from outside the request, it says the cards are marked. */
export function ShortfallStrip({ billboard }: { billboard: BillboardModel }) {
  const warnings = warningsOf(billboard, false)
  if (!billboard.open || (!billboard.shortfall && warnings.length === 0))
    return null
  const marked = billboard.films.some((film) => film.outsideRequest)
  return (
    <div className="flex flex-col gap-xs">
      {billboard.shortfall && (
        <Notice tone="alert">
          {billboard.shortfall}
          {marked && ` ${BILLBOARD.shortfallMarked}`}
        </Notice>
      )}
      {warnings.length > 0 && <Warnings warnings={warnings} />}
    </div>
  )
}

/** The warnings about the server's setup (a source with no key, one that
 * did not answer), at the Cartaz's foot (#1407): they are no fact of the
 * night, and on top they pushed the films down. */
export function SetupStrip({ billboard }: { billboard: BillboardModel }) {
  const warnings = warningsOf(billboard, true)
  if (!billboard.open || warnings.length === 0) return null
  return <Warnings warnings={warnings} />
}

/** The version's warnings in plain words: the setup's or the night's. */
const warningsOf = (billboard: BillboardModel, setup: boolean) =>
  plainWarnings(
    (billboard.warnings ?? []).filter((w) => isSetupWarning(w) === setup),
    childLimitOf(billboard.request),
  )

function Warnings({ warnings }: { warnings: readonly string[] }) {
  return (
    <Notice>
      {warnings.map((warning) => (
        <span key={warning} className="block">
          {warning}
        </span>
      ))}
    </Notice>
  )
}
