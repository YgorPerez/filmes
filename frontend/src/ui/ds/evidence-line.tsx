import type { ReactNode } from 'react'
import { cx } from './cx'

// One line of Evidência (#990): why the app thinks what it thinks of a
// film. The Força is the app's reading, so its three dots are the aisle
// light (The Two Lights Rule), filled one to three, and the screen reader
// hears it in words ("Força forte"). A line that weighs against the film
// says so in words, never by colour alone. Its source, smaller, under it,
// named as one ("Fonte: Wikidata"). `EvidenceKey` reads the dots once,
// above the lines (#1034).

export type EvidenceStrength = 'strong' | 'moderate' | 'weak'

const LEVEL: Record<EvidenceStrength, number> = {
  strong: 3,
  moderate: 2,
  weak: 1,
}

const WORD: Record<EvidenceStrength, string> = {
  strong: 'forte',
  moderate: 'moderada',
  weak: 'fraca',
}

function Dots({
  strength,
  hidden = false,
}: {
  strength: EvidenceStrength
  /** The key's: its word beside it says the Força already. */
  hidden?: boolean
}) {
  const filled = LEVEL[strength]
  return (
    <span
      {...(hidden
        ? { 'aria-hidden': true }
        : { role: 'img', 'aria-label': `Força ${WORD[strength]}` })}
      data-level={filled}
      className="inline-flex gap-1"
    >
      {[1, 2, 3].map((dot) => (
        <span
          key={dot}
          className={cx(
            'size-2 rounded-full border-(length:--border-width-stroke) border-mark-ink',
            dot <= filled && 'bg-mark-ink',
          )}
        />
      ))}
    </span>
  )
}

export function EvidenceLine({
  strength,
  against = false,
  source,
  children,
}: {
  strength: EvidenceStrength
  /** It weighs against the film. */
  against?: boolean
  /** Where the Fato came from ("Letterboxd do Bruno"). */
  source?: string | null
  children: ReactNode
}) {
  return (
    <li className="grid grid-cols-[2.25rem_1fr] gap-2 font-ui text-body-m text-fg">
      <span className="flex h-lh items-center">
        <Dots strength={strength} />
      </span>
      <span className="min-w-0 text-pretty">
        {children}
        {against && (
          <span className="ml-1.5 inline-block rounded-xs border border-line-strong px-1.5 align-[0.1em] text-caption text-fg-2">
            pesa contra
          </span>
        )}
        {source && (
          <span className="block text-caption text-fg-2">Fonte: {source}</span>
        )}
      </span>
    </li>
  )
}

/** What the dots say, once, above the lines: "Força ●●● forte ●●○
 * moderada ●○○ fraca". */
export function EvidenceKey() {
  return (
    <p className="flex flex-wrap items-center gap-x-3 gap-y-1 font-ui text-caption text-fg-2">
      <span>Força:</span>
      {(['strong', 'moderate', 'weak'] as const).map((strength) => (
        <span key={strength} className="inline-flex items-center gap-1.5">
          <Dots strength={strength} hidden />
          {WORD[strength]}
        </span>
      ))}
    </p>
  )
}
