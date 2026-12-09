import type { Billboard as BillboardModel } from '@filmes/engine'
import { childLimitOf, plainWarnings } from '#/content/plain-warning'

/** The strip at the top of the Cartaz: the Falta [shortfall] (#357), when
 * fewer films passed than asked or a Restrição was relaxed to fill the list
 * ("Acabaram os parecidos com Home Alone; entraram 3 de antes de 1990"),
 * and then the Recomendação's warnings, each once (#550): a Veto the
 * request lifted, a Clima outside the vocabulary, a source without its key.
 * Nothing without either, or once the Session is closed. A source with
 * no key is said in plain words, without its variable (#1036); OMDb's,
 * in a Session with a child, as the child's rule (#1094). */
export function ShortfallStrip({ billboard }: { billboard: BillboardModel }) {
  const warnings = plainWarnings(
    billboard.warnings ?? [],
    childLimitOf(billboard.request),
  )
  if (!billboard.open || (!billboard.shortfall && warnings.length === 0))
    return null
  return (
    <div
      role="note"
      className="flex flex-col gap-xs rounded-md border border-line bg-raised px-md py-sm text-caption text-pretty text-fg"
    >
      {billboard.shortfall && <p>{billboard.shortfall}</p>}
      {warnings.map((warning) => (
        <p key={warning}>{warning}</p>
      ))}
    </div>
  )
}
