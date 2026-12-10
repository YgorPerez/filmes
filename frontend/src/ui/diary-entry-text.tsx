import type { DiaryEntryJson } from '@filmes/engine'
import { shortDate } from './dates'
import { PROFILE } from './profile.copy'
import { SpoilerFold } from './kit/spoiler-fold'

// What an entry of the Diário says to whoever reads it (#594, #602; on the
// design system in #993): the day she watched it (or that she does not
// remember), her Nota, whether she saw it again, then her Resenha, a
// paragraph per blank line, folded when it has a Spoiler. The Perfil lists
// them; the entry's page has one. Her Nota is hers, not the app's: plain
// text, never the aisle light's amber.

export function DiaryEntryMeta({ entry }: { entry: DiaryEntryJson }) {
  const { diary } = PROFILE
  return (
    <p className="flex flex-wrap gap-x-3 font-ui text-caption text-fg-2 tabular-nums">
      <span>
        {entry.watched === null ? diary.forgotten : shortDate(entry.watched)}
      </span>
      {entry.rating !== null && (
        <span
          aria-label={diary.ratingLabel(entry.rating)}
          className="font-semibold text-fg"
        >
          {diary.rating(entry.rating)}
        </span>
      )}
      {entry.rewatched && <span>{diary.rewatched}</span>}
      {/* Only she reads a private entry, on her own Perfil too: it says so
          there, as her Diário does (#1044). */}
      {entry.visibility === 'private' && (
        <span className="rounded-xs bg-sunken px-1.5 font-semibold text-fg">
          {diary.onlyYou}
        </span>
      )}
    </p>
  )
}

/** The Resenha; with a Spoiler, folded behind its summary. */
export function DiaryEntryWriteup({ entry }: { entry: DiaryEntryJson }) {
  if (entry.writeup === null) return null
  if (!entry.spoiler) return <Writeup text={entry.writeup} />
  return (
    <SpoilerFold
      className="font-ui text-body-m"
      summaryClassName="flex min-h-11 items-center text-fg-2 underline underline-offset-3"
    >
      <Writeup text={entry.writeup} />
    </SpoilerFold>
  )
}

/** A paragraph per blank line. */
function Writeup({ text }: { text: string }) {
  return (
    <div className="flex flex-col gap-2 font-ui text-body-m text-pretty break-words whitespace-pre-line text-fg">
      {text.split(/\n\s*\n/).map((part, index) => (
        // The paragraphs never move: their place is their key.
        <p key={`${index}-${part.length}`}>{part}</p>
      ))}
    </div>
  )
}
