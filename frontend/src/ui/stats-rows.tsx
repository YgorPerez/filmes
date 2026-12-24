import {
  entryRow,
  isOfPeople,
  type StatsOrder,
  type StatsRing,
} from '@filmes/finder/stats-lists'
import type { StatsScope } from '@filmes/finder/stats-page'
import type { StatsFace } from '#/platform/stats'
import { cx } from './ds/cx'
import { Icon } from './ds/icons'
import { ProgressRing } from './ds/progress-ring'
import { Stars } from './ds/stars'
import { initialsOf } from './ficha-words'

// A row of the lists of the Estatísticas (#3194): a person with her photo, or a genre with its bar; and a list of the
// progress with its ring. On the page a row unfolds its posters; in the whole list it opens them.

const ROW_BUTTON =
  'flex min-h-14 w-full min-w-0 cursor-pointer items-center gap-3 rounded-sm py-2 text-left font-ui text-fg hover:bg-sunken focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-ink'

const valueOf = ({ titles, mean }: StatsFace, order: StatsOrder) =>
  order === 'watched' ? titles : (mean ?? 0)

/** What the longest bar of a list is worth: its first, or 5 stars. */
export const topOf = (entries: readonly StatsFace[], order: StatsOrder) =>
  order === 'rated' ? 10 : Math.max(1, ...entries.map((one) => one.titles))

function Face({ name, photo }: { name: string; photo: string | null }) {
  const look = 'size-11 shrink-0 rounded-full border border-line bg-sunken'
  return photo === null ? (
    <span
      aria-hidden="true"
      className={cx(
        look,
        'inline-flex items-center justify-center text-control-s text-fg-2',
      )}
    >
      {initialsOf(name)}
    </span>
  ) : (
    <img
      src={photo}
      alt=""
      width={44}
      height={44}
      decoding="async"
      loading="lazy"
      className={cx(look, 'object-cover')}
    />
  )
}

type EntryRowProps = {
  /** The list it is of. */
  of: string
  entry: StatsFace
  scope: StatsScope
  order: StatsOrder
  /** What a whole bar is worth. */
  top: number
  /** Whether its posters are under it; absent where they open elsewhere. */
  open?: boolean
  onOpen: (button: HTMLButtonElement) => void
}

export function EntryRow({
  of,
  entry,
  scope,
  order,
  top,
  open,
  onOpen,
}: EntryRowProps) {
  const row = entryRow(entry, scope)
  const people = isOfPeople(of)
  return (
    <button
      type="button"
      aria-label={row.caption}
      aria-expanded={open}
      onClick={(event) => onOpen(event.currentTarget)}
      className={ROW_BUTTON}
    >
      {people && <Face name={row.name} photo={entry.photo} />}
      <span className="flex min-w-0 flex-1 flex-col gap-1.5">
        <span className="flex items-baseline justify-between gap-3">
          <span
            className={cx(
              'min-w-0 wrap-anywhere',
              open ? 'text-control-m font-bold' : 'text-control-m',
            )}
          >
            {row.name}
          </span>
          <span className="flex shrink-0 items-baseline gap-2 text-caption text-fg-2 tabular-nums">
            {row.count}
            {row.mean !== null && <Stars rating={row.mean} mean />}
          </span>
        </span>
        {!people && (
          <span
            aria-hidden="true"
            className="h-1.5 w-full overflow-hidden rounded-full bg-line"
          >
            <span
              className={cx(
                'block h-full rounded-full',
                open ? 'bg-brand-ink' : 'bg-line-strong',
              )}
              style={{ width: `${(100 * valueOf(entry, order)) / top}%` }}
            />
          </span>
        )}
      </span>
      <Icon
        name={open === undefined ? 'chevronRight' : 'chevronDown'}
        size={18}
        className={cx('shrink-0 text-fg-2', open && 'rotate-180')}
      />
    </button>
  )
}

export function RingRow({
  ring,
  onOpen,
}: {
  ring: StatsRing
  onOpen: (button: HTMLButtonElement) => void
}) {
  return (
    <button
      type="button"
      aria-label={ring.caption}
      onClick={(event) => onOpen(event.currentTarget)}
      className={ROW_BUTTON}
    >
      <ProgressRing share={ring.share}>{ring.count}</ProgressRing>
      <RingWords ring={ring} />
      <Icon name="chevronRight" size={18} className="shrink-0 text-fg-2" />
    </button>
  )
}

/** The list, how many it has and whose it is, beside its ring. */
export function RingWords({ ring }: { ring: StatsRing }) {
  return (
    <span className="flex min-w-0 flex-1 flex-col">
      <span className="text-control-s wrap-anywhere">{ring.name}</span>
      <span className="text-caption text-fg-2 tabular-nums">{ring.of}</span>
      {ring.note !== null && (
        <span className="text-caption wrap-anywhere text-fg-2">
          {ring.note}
        </span>
      )}
    </span>
  )
}
