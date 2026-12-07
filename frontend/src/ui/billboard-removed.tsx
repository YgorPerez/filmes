import type { Billboard as BillboardModel } from '@filmes/engine'
import { REMOVED } from './billboard-removed.copy'
import { buttonVariants } from './kit/button-variants'

// What a tag Restrição took out of the top (#538), on an open Cartaz: a
// folded strip per Restrição ("3 tirados por nada triste: 50/50
// (deprimente), ..."), and inside it "Trazer de volta" per film. Pressing
// it marks the film; Enviar sends `trazer: <id>`, and the redo brings the
// film back at the end of the list, keeping the rest. Nothing when the
// version took nothing out or the Session is closed.

type Props = {
  billboard: BillboardModel
  /** The films marked to come back. */
  bringBack: readonly string[]
  onChange: (bringBack: string[]) => void
}

/** The marks with `id` toggled, in the order pressed. */
const toggled = (bringBack: readonly string[], id: string) =>
  bringBack.includes(id)
    ? bringBack.filter((other) => other !== id)
    : [...bringBack, id]

export function RemovedStrip({ billboard, bringBack, onChange }: Props) {
  if (!billboard.open || !billboard.removed?.length) return null
  const back = new Set(bringBack)
  return (
    <div className="flex flex-col gap-xs">
      {billboard.removed.map((group) => (
        <details
          key={group.constraint}
          className="rounded-card border border-rule bg-surface px-md py-sm text-meta text-ink"
        >
          <summary className="cursor-pointer text-pretty">
            {REMOVED.line(group.text, group.films)}
          </summary>
          <ul className="mt-sm flex flex-col gap-xs">
            {group.films.map((film) => {
              const on = back.has(film.id)
              return (
                <li
                  key={film.id}
                  className="flex items-center justify-between gap-md"
                >
                  <span>
                    {film.title}
                    {film.tag !== null && (
                      <span className="text-ink-2"> ({film.tag})</span>
                    )}
                  </span>
                  <button
                    type="button"
                    aria-pressed={on}
                    aria-label={REMOVED.bringBackLabel(film.title)}
                    onClick={() => onChange(toggled(bringBack, film.id))}
                    className={buttonVariants({ variant: 'option' })}
                  >
                    {on ? REMOVED.brought : REMOVED.bringBack}
                  </button>
                </li>
              )
            })}
          </ul>
          <p className="mt-sm text-ink-2">{REMOVED.hint}</p>
        </details>
      ))}
    </div>
  )
}
