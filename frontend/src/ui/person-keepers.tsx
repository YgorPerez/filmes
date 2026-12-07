import type { ReactNode } from 'react'
import type { Keeper } from '@filmes/engine'
import { FoldRow } from './kit/fold-row'
import { buttonClass } from './ds/button-class'
import { ActionForm, Submit } from './person-parts'
import { KEEPERS } from './person-keepers.copy'

// "Quem cuida de você" (#518, map #458), on Meu gosto only: the Contas
// that keep her Pessoa (`keeper`), kept after she claimed it, each with a
// "Tirar" that asks first. None, no fold: only what the last post did,
// since taking the last one away empties it.

export function KeepersFold({
  slug,
  keepers,
  open,
  status,
}: {
  slug: string
  keepers: readonly Keeper[]
  /** Open from the start: a form of it just posted. */
  open?: boolean
  /** What the last post of it did. */
  status?: ReactNode
}) {
  if (keepers.length === 0) return status ?? null
  return (
    <FoldRow id="cuidam" summary={KEEPERS.title(keepers.length)} open={open}>
      <div className="flex flex-col gap-md">
        {status}
        <p className="text-meta text-ink-2">{KEEPERS.lead}</p>
        <ul className="flex flex-col gap-sm">
          {keepers.map((keeper) => (
            <li
              key={keeper.person}
              className="flex flex-wrap items-start justify-between gap-sm"
            >
              <span className="min-h-touch content-center">{keeper.name}</span>
              <details className="group">
                <summary
                  className={buttonClass({
                    variant: 'secondary',
                    className:
                      'list-none group-open:border-2 group-open:border-ink [&::-webkit-details-marker]:hidden',
                  })}
                >
                  {KEEPERS.remove}
                </summary>
                <div className="mt-sm flex max-w-[360px] flex-col gap-sm rounded-field bg-surface-2 p-lg">
                  <p className="text-meta">{KEEPERS.warning(keeper.name)}</p>
                  <ActionForm
                    slug={slug}
                    action="tirar-cuidador"
                    label={KEEPERS.confirm(keeper.name)}
                    busy={KEEPERS.busy}
                  >
                    <input
                      type="hidden"
                      name="cuidador"
                      value={keeper.person}
                    />
                    <Submit>{KEEPERS.confirm(keeper.name)}</Submit>
                  </ActionForm>
                </div>
              </details>
            </li>
          ))}
        </ul>
      </div>
    </FoldRow>
  )
}
