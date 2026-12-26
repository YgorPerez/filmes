import { useId } from 'react'
import { detailsOf, type ListedSources } from '@filmes/finder/source-details'
import {
  sourceGroups,
  type Listener,
  type SourceCard,
  type SourceRow,
} from '@filmes/finder/source-card'
import { InlineIcon } from './ds/icons'
import { LanguageMark } from './ds/language-flag'

// Qualidade › Ver todas as fontes (#2046, #3645, #3652): the Fontes de reprodução by resolution, each a card of two lines: the picture and the
// size, then the languages and the channels. The number, codec, addons and release name are in Detalhes. What a card
// says is `sourceCard`'s, the same in the app.

const badge =
  'rounded-xs border border-line px-1.5 text-caption whitespace-nowrap'

function Languages({ card }: { card: SourceCard }) {
  return (
    <>
      {card.languages.map((mark) => (
        <LanguageMark key={mark.code} mark={mark} unsure={card.guessed} />
      ))}
      {card.more && <span className="text-fg-2">+{card.more}</span>}
    </>
  )
}

function Row({
  row: { next, card },
  name,
  checked,
  choose,
}: {
  row: SourceRow
  name: string
  checked: boolean
  choose: () => void
}) {
  return (
    <label className="relative flex min-h-11 cursor-pointer items-start gap-3 rounded-sm p-2 hover:bg-lifted has-checked:bg-lifted has-focus-visible:outline-2 has-focus-visible:outline-fg">
      <input
        type="radio"
        name={name}
        value={next}
        checked={checked}
        onChange={choose}
        aria-label={card.spoken}
        className="peer absolute inset-0 size-full cursor-pointer appearance-none opacity-0"
      />
      <InlineIcon
        name="check"
        className="mt-1 size-[18px] shrink-0 opacity-0 peer-checked:opacity-100"
      />
      {/* A screen reader hears the card once, in words, from the radio. */}
      <span aria-hidden className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="flex items-baseline justify-between gap-2">
          <span className="flex min-w-0 flex-wrap items-baseline gap-x-2">
            <span className="text-title-m">{card.quality}</span>
            {card.hdr && <span className={badge}>{card.hdr}</span>}
            {/* The check marks the one playing. The app's pick wears its light (DESIGN, Two Lights). */}
            {card.notes.includes('recomendada') && (
              <span className="text-caption font-semibold text-mark-ink">
                recomendada
              </span>
            )}
          </span>
          {card.size && (
            <span className="text-body-m whitespace-nowrap tabular-nums">
              {card.size}
            </span>
          )}
        </span>
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-caption">
          <Languages card={card} />
          {card.dubbed && <span className={badge}>Dublado</span>}
          {card.channels && <span className="text-fg-2">{card.channels}</span>}
        </span>
      </span>
    </label>
  )
}

/** The list, one group per resolution. */
export function SourceList({
  source,
  languages,
  disabled = false,
  choose,
}: {
  source: ListedSources
  /** The profile's audio languages, the first wanted first. */
  languages: Listener['languages']
  disabled?: boolean
  choose: (next: number) => void
}) {
  const name = useId()
  const available = new Set(source.sources)
  const groups = sourceGroups(
    detailsOf(source).filter((file) => available.has(file.next)),
    source.next,
    { languages, original: source.originalAudio },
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
