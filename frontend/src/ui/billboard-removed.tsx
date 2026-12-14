import type { Billboard as BillboardModel } from '@filmes/engine'
import { REMOVED } from './billboard-removed.copy'
import { buttonVariants } from './session-actions'
import { InlineIcon as Icon } from './ds/icons'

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
          className="rounded-md border border-line bg-raised px-md py-xs text-caption text-fg"
        >
          {/* The Cartaz's fold: 44px, the chevron turned up open (#1359). */}
          <summary className="flex min-h-touch cursor-pointer list-none items-center justify-between gap-sm text-pretty [&::-webkit-details-marker]:hidden">
            {REMOVED.line(group.text, group.films)}
            <Icon
              name="chevron"
              className="size-[18px] shrink-0 text-fg-2 transition-[rotate] [details[open]>summary>&]:rotate-180 motion-reduce:transition-none"
            />
          </summary>
          <ul className="mt-xs flex flex-col gap-xs">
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
                      <span className="text-fg-2"> ({film.tag})</span>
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
          <p className="mt-sm mb-xs text-fg-2">{REMOVED.hint}</p>
        </details>
      ))}
    </div>
  )
}
