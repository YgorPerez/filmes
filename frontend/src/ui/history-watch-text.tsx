import type { HistoryItem } from '@filmes/engine'
import { SpoilerFold } from './feed'

// What she thought of a watch, on its page (#602, #1744; on the design system in #993): a paragraph per blank line,
// folded when it has a Spoiler.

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
