import { Fragment, useId } from 'react'
import {
  detailsOf,
  sourceGroups,
  type ListedSources,
} from '@filmes/finder/source-details'
import { InlineIcon } from './ds/icons'

// Opções › Fonte (#2046, map #2041): the Fontes de reprodução by resolution, each with what it is (codec, HDR, size,
// audio, seeders, provider) and its release name, the one playing checked and the best ranked "recomendada".

/** A release name may break after each dot, not mid-word. */
const breakable = (release: string) =>
  release.split('.').map((part, i, parts) => (
    <Fragment key={i}>
      {part}
      {i < parts.length - 1 && (
        <>
          .<wbr />
        </>
      )}
    </Fragment>
  ))

const badge =
  'rounded-xs border border-line px-1.5 text-caption tabular-nums whitespace-nowrap'

function Row({
  row,
  name,
  checked,
  choose,
}: {
  row: ReturnType<typeof sourceGroups>[number]['rows'][number]
  name: string
  checked: boolean
  choose: () => void
}) {
  return (
    <label className="relative flex min-h-11 cursor-pointer items-start gap-3 rounded-sm p-2 hover:bg-lifted has-checked:bg-lifted has-focus-visible:outline-2 has-focus-visible:outline-fg">
      <input
        type="radio"
        name={name}
        value={row.next}
        checked={checked}
        onChange={choose}
        className="peer absolute inset-0 size-full cursor-pointer appearance-none opacity-0"
      />
      <InlineIcon
        name="check"
        className="mt-0.5 size-[18px] shrink-0 opacity-0 peer-checked:opacity-100"
      />
      <span className="flex min-w-0 flex-col gap-1">
        <span className="flex flex-wrap gap-1">
          {row.badges.map((text) => (
            <Fragment key={text}>
              <span className={badge}>{text}</span>{' '}
            </Fragment>
          ))}
        </span>{' '}
        {row.release && (
          <span className="line-clamp-2 text-caption wrap-anywhere text-fg-2">
            {breakable(row.release)}
          </span>
        )}{' '}
        {row.notes.length > 0 && (
          <span className="text-caption font-semibold">
            {row.notes.map((note, i) => (
              <Fragment key={note}>
                {i > 0 && ' · '}
                {/* The app's pick wears its light (DESIGN, Two Lights). */}
                <span className={note === 'recomendada' ? 'text-mark-ink' : ''}>
                  {note}
                </span>
              </Fragment>
            ))}
          </span>
        )}
      </span>
    </label>
  )
}

/** The list, one group per resolution. */
export function SourceList({
  source,
  disabled = false,
  choose,
}: {
  source: ListedSources
  disabled?: boolean
  choose: (next: number) => void
}) {
  const name = useId()
  const available = new Set(source.sources)
  const groups = sourceGroups(
    detailsOf(source).filter((file) => available.has(file.next)),
    source.next,
  )
  return (
    <div className="flex min-w-0 flex-col gap-4">
      {groups.map((group) => (
        <fieldset
          key={group.label}
          disabled={disabled}
          className="flex min-w-0 flex-col gap-1"
        >
          <legend className="mb-1 px-2 text-title-s">{group.label}</legend>
          {group.rows.map((row) => (
            <Row
              key={row.next}
              row={row}
              name={name}
              checked={row.next === source.next}
              choose={() => choose(row.next)}
            />
          ))}
        </fieldset>
      ))}
    </div>
  )
}
