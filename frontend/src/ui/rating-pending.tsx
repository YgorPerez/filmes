import { rateModeSubmit } from '#/content/taste-mutations'
import { MutationForm } from '#/ui/post-form'
import { ratingField } from '#/content/rating-form'
import { seenField } from '#/content/gallery-rating'
import { GALLERY_RATING } from './gallery-rating.copy'
import { Button } from './ds/button'

// The pending count of the Galeria's rating mode (#569) and its Pronto: a
// POST form that carries the draft, `nota.<tt…>` for each Nota and
// `visto.<tt…>` for each "Vi, sem nota", to `action`, which writes it all
// in one commit. A piece of its own, so the per-Session "Quem já viu?"
// grid (#543) can take it. Dar notas shows it only with something to
// save, her Notas' count under it (#1558).

/** The films the Dono marked, not written yet: a Nota or "seen". */
export type PendingDraft = Readonly<Record<string, number | 'seen'>>

export function RatingPending({
  draft,
  action,
  onSend,
  saga = 0,
  progress,
}: {
  draft: PendingDraft
  /** The opened saga's films, waiting for the saga's own Gravar (#1513). */
  saga?: number
  /** Where Pronto posts, with the page's query. */
  action: string
  /** Pronto is on its way: leaving no longer loses anything. */
  onSend?: () => void
  /** Her Notas against the ruler's minimum, under the count (#1558): on
   * Dar notas, the count moves here while something waits. */
  progress?: string
}) {
  const entries = Object.entries(draft)
  const seen = entries.filter(([, value]) => value === 'seen').length
  return (
    <MutationForm
      submit={rateModeSubmit}
      values={Object.fromEntries(
        entries.map(([film, value]) =>
          value === 'seen'
            ? [seenField(film), 'sim']
            : [ratingField(film), value],
        ),
      )}

      action={action}
      onSubmit={onSend}
      className="flex items-center justify-between gap-md"
    >
      <div className="flex min-w-0 flex-col">
        <p
          aria-live="polite"
          className="font-display text-row-title tabular-nums"
        >
          {GALLERY_RATING.pending(entries.length - seen, seen, saga)}
        </p>
        {progress !== undefined && (
          <p className="text-caption text-fg-2 tabular-nums">{progress}</p>
        )}
      </div>
      <Button type="submit" disabled={entries.length === 0}>
        {GALLERY_RATING.done}
      </Button>
    </MutationForm>
  )
}
