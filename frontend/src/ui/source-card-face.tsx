import type { SourceCard } from '@filmes/finder/source-card'
import { LanguageMark } from './ds/language-flag'

const badge =
  'rounded-xs border border-line px-1.5 text-caption whitespace-nowrap'

/** What the card of a Fonte de reprodução shows (#3645), in two lines: the picture and the size, then the languages
 * and the channels. A screen reader hears the card once, in words, from the control it is in. */
export function SourceCardFace({
  card,
  recommended,
}: {
  card: Omit<SourceCard, 'notes' | 'spoken'>
  recommended?: boolean
}) {
  return (
    <span aria-hidden className="flex min-w-0 flex-1 flex-col gap-1">
      <span className="flex items-baseline justify-between gap-2">
        <span className="flex min-w-0 flex-wrap items-baseline gap-x-2">
          <span className="text-title-m">{card.quality}</span>
          {card.hdr && <span className={badge}>{card.hdr}</span>}
          {/* The check marks the one playing. The app's pick wears its light (DESIGN, Two Lights). */}
          {recommended && (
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
        {card.languages.map((mark) => (
          <LanguageMark key={mark.code} mark={mark} unsure={card.guessed} />
        ))}
        {card.more && <span className="text-fg-2">+{card.more}</span>}
        {card.dubbed && <span className={badge}>Dublado</span>}
        {card.channels && <span className="text-fg-2">{card.channels}</span>}
      </span>
    </span>
  )
}
