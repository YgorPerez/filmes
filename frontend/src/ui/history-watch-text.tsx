import type { HistoryItem } from '@filmes/engine'
import { shortDate } from './dates'
import { PROFILE } from './profile.copy'
import { SpoilerFold } from './kit/spoiler-fold'

// What a watch of her Histórico says on its page (#594, #602, #1744; on the
// design system in #993): the day she watched it (or that she does not
// remember), her Nota, whether she saw it again, then what she thought, a
// paragraph per blank line, folded when it has a Spoiler. Her Nota is hers, not the app's: plain
// text, never the aisle light's amber.

export function WatchMeta({ watch }: { watch: HistoryItem }) {
  const { watch: words } = PROFILE
  return (
    <p className="flex flex-wrap gap-x-3 font-ui text-caption text-fg-2 tabular-nums">
      <span>{watch.day === null ? words.forgotten : shortDate(watch.day)}</span>
      {watch.rating !== null && (
        <span
          aria-label={words.ratingLabel(watch.rating)}
          className="font-semibold text-fg"
        >
          {words.rating(watch.rating)}
        </span>
      )}
      {watch.rewatch && <span>{words.rewatched}</span>}
      {/* Only she reads a private entry, on her own Perfil too: it says so
          there, as her Diário does (#1044). */}
      {watch.visibility === 'private' && (
        <span className="rounded-xs bg-sunken px-1.5 font-semibold text-fg">
          {words.onlyYou}
        </span>
      )}
    </p>
  )
}

/** The Resenha; with a Spoiler, folded behind its summary. */
export function WatchText({ watch }: { watch: HistoryItem }) {
  if (watch.text === null) return null
  if (!watch.spoiler) return <Writeup text={watch.text} />
  return (
    <SpoilerFold
      className="font-ui text-body-m"
      summaryClassName="flex min-h-11 items-center text-fg-2 underline underline-offset-3"
    >
      <Writeup text={watch.text} />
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
