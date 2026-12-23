import type { HistoryItem } from '@filmes/engine'
import { DIARY } from '@filmes/finder/diary'
import { shortDate } from './dates'
import { Stars } from './ds/stars'

// What a watch says of itself, on its page and in the Diário's sheet (#594, #1744, #2983). Her Nota is hers, not the
// app's: her stars, never the aisle light's amber.

export function WatchMeta({
  watch,
  noDay,
  source,
  hidden = false,
}: {
  watch: Pick<HistoryItem, 'day' | 'rating' | 'rewatch' | 'visibility'>
  /** In the day's place when she gave none. */
  noDay: string
  /** Where it came from. */
  source?: string
  /** An admin hid it, and nothing else on the screen says so. */
  hidden?: boolean
}) {
  return (
    <p className="flex flex-wrap gap-x-3 font-ui text-caption text-fg-2 tabular-nums">
      <span>{watch.day === null ? noDay : shortDate(watch.day)}</span>
      {source && <span>{source}</span>}
      {watch.rating !== null && (
        <Stars rating={watch.rating} className="font-semibold text-fg" />
      )}
      {watch.rewatch && <span>{DIARY.rewatch}</span>}
      {/* Only she reads a private entry, on her own Perfil too: it says so
          there, as her Diário does (#1044). */}
      {watch.visibility === 'private' && <Tag>{DIARY.onlyYou}</Tag>}
      {hidden && <Tag>{DIARY.hidden}</Tag>}
    </p>
  )
}

function Tag({ children }: { children: string }) {
  return (
    <span className="rounded-xs bg-sunken px-1.5 font-semibold text-fg">
      {children}
    </span>
  )
}
