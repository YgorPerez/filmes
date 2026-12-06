import type { DiaryEntryJson } from '@filmes/engine'
import { shortDate } from './dates'
import { PROFILE } from './profile.copy'

// What an entry of the Diário says to whoever reads it (#594, #602): the
// day she watched it (or that she does not remember), her Nota, whether
// she saw it again, then her Resenha, a paragraph per blank line, folded
// when it has a Spoiler. The Perfil lists them; the entry's page has one.

export function DiaryEntryMeta({ entry }: { entry: DiaryEntryJson }) {
  const { diary } = PROFILE
  return (
    <p className="flex flex-wrap gap-x-md text-meta text-ink-2 tabular-nums">
      <span>
        {entry.watched === null ? diary.forgotten : shortDate(entry.watched)}
      </span>
      {entry.rating !== null && (
        <span aria-label={diary.ratingLabel(entry.rating)}>
          {diary.rating(entry.rating)}
        </span>
      )}
      {entry.rewatched && <span>{diary.rewatched}</span>}
    </p>
  )
}

/** The Resenha; with a Spoiler, folded behind its summary. */
export function DiaryEntryWriteup({ entry }: { entry: DiaryEntryJson }) {
  if (entry.writeup === null) return null
  if (!entry.spoiler) return <Writeup text={entry.writeup} />
  return (
    <details className="text-evidence">
      <summary className="min-h-touch cursor-pointer content-center text-ink-2 underline underline-offset-3">
        {PROFILE.diary.spoiler}
      </summary>
      <Writeup text={entry.writeup} />
    </details>
  )
}

/** A paragraph per blank line. */
function Writeup({ text }: { text: string }) {
  return (
    <div className="flex flex-col gap-sm text-evidence text-pretty break-words whitespace-pre-line">
      {text.split(/\n\s*\n/).map((part, index) => (
        // The paragraphs never move: their place is their key.
        <p key={`${index}-${part.length}`}>{part}</p>
      ))}
    </div>
  )
}
