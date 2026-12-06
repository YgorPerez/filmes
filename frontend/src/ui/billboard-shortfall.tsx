import type { Billboard as BillboardModel } from '@filmes/engine'

/** The strip at the top of the Cartaz: the Falta [shortfall] (#357), when
 * fewer films passed than asked or a Restrição was relaxed to fill the list
 * ("Acabaram os parecidos com Home Alone; entraram 3 de antes de 1990"),
 * and then the Recomendação's warnings, each once (#550): a Veto the
 * request lifted, a Clima outside the vocabulary, a source without its key.
 * Nothing without either, or once the Session is closed. */
export function ShortfallStrip({ billboard }: { billboard: BillboardModel }) {
  const warnings = billboard.warnings ?? []
  if (!billboard.open || (!billboard.shortfall && warnings.length === 0))
    return null
  return (
    <div
      role="note"
      className="flex flex-col gap-xs rounded-card border border-rule bg-surface px-md py-sm text-meta text-pretty text-ink"
    >
      {billboard.shortfall && <p>{billboard.shortfall}</p>}
      {warnings.map((warning) => (
        <p key={warning}>{warning}</p>
      ))}
    </div>
  )
}
