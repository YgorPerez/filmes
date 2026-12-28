import type { SourceCard } from '@filmes/finder/source-card'
import { LanguageMark } from './ds/language-flag'

// What a Fonte's card shows (#3645), in the list of Qualidade, in Detalhes (#3760) and on the TV's remote (#3765): the picture and the size, then
// the languages and the channels. What it says is `sourceCard`'s, the same in the app.

const badge =
  'rounded-xs border border-line px-1.5 text-caption whitespace-nowrap'

/** Hidden from a screen reader, which hears `card.spoken` from who draws it. */
export function SourceCardFace({ card }: { card: Omit<SourceCard, 'spoken'> }) {
  const { languages, more, dubbed, channels } = card
  return (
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
      {(languages.length > 0 || dubbed || channels) && (
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-caption">
          {languages.map((mark) => (
            <LanguageMark key={mark.code} mark={mark} unsure={card.guessed} />
          ))}
          {more && <span className="text-fg-2">+{more}</span>}
          {dubbed && <span className={badge}>Dublado</span>}
          {channels && <span className="text-fg-2">{channels}</span>}
        </span>
      )}
    </span>
  )
}
