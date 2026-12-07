import type { BillboardFilm, BillboardPerson } from '@filmes/engine'
import { useState } from 'react'
import type { FilmMarks } from './billboard-marks'
import { CartazIcon } from './billboard-icons'
import { useTitleKind } from './billboard-kind'
import { REWATCH } from './billboard-rewatch.copy'
import { buttonVariants } from './kit/button-variants'
import { MarkText } from './kit/option'

// Já vi, mas reveria on a film of the Cartaz (#401): under the Já vi row, a
// link that opens the same pills per Presente, and stays open once someone
// is marked, so a card without it looks as before. It records her Já visto, but the film stays
// on the list and her Já visto no longer weighs against it. One Presente
// is never in both rows: marking her here takes her Já vi off, and the Já
// vi row does the reverse (`FilmMarksControls`).

/** The film's marks with `slug` in the reveria, or out of it. */
function withRewatch(
  marks: FilmMarks,
  people: readonly BillboardPerson[],
  slug: string,
  on: boolean,
): FilmMarks {
  const next = new Set(marks.rewatch)
  if (on) next.add(slug)
  else next.delete(slug)
  return {
    ...marks,
    rewatch: people.map((p) => p.slug).filter((s) => next.has(s)),
    seen: on ? marks.seen.filter((s) => s !== slug) : marks.seen,
  }
}

/** The reveria row: its label, then a pill per Presente; folded behind a
 * link until opened or marked. */
export function RewatchMarks({
  film,
  people,
  marks,
  onChange,
}: {
  film: BillboardFilm
  people: readonly BillboardPerson[]
  marks: FilmMarks
  onChange: (marks: FilmMarks) => void
}) {
  const on = new Set(marks.rewatch)
  const [open, setOpen] = useState(false)
  const show = useTitleKind() === 'show'
  if (!open && on.size === 0)
    return (
      <button
        type="button"
        aria-expanded={false}
        onClick={() => setOpen(true)}
        className={buttonVariants({ variant: 'link', className: 'self-start' })}
      >
        {REWATCH.open}
      </button>
    )
  return (
    <div
      role="group"
      aria-label={REWATCH.group(film.position, show)}
      className="flex flex-wrap items-center gap-x-xs gap-y-sm"
    >
      <span className="mr-2xs font-display text-label text-ink-2 uppercase">
        {REWATCH.label}
      </span>
      {people.map((p) => (
        <button
          key={p.slug}
          type="button"
          aria-pressed={on.has(p.slug)}
          aria-label={REWATCH.person(p.label)}
          onClick={() =>
            onChange(withRewatch(marks, people, p.slug, !on.has(p.slug)))
          }
          className={buttonVariants({
            variant: 'option',
            className: 'gap-2xs px-xl aria-pressed:px-1',
          })}
        >
          {on.has(p.slug) && (
            <CartazIcon name="check" className="size-4 shrink-0" />
          )}
          <MarkText>{p.label}</MarkText>
        </button>
      ))}
    </div>
  )
}
