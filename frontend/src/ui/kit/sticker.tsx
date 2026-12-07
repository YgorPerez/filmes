import type { ReactNode } from 'react'

// The stickers stuck on a tape (DESIGN.md, Adesivos de estado): flat colour,
// `on-sticker` text in both themes, turned by at most 12°. The caller places
// them (`absolute` and its offsets); the sticker only says what it is.
// It comes in stuck: from 1.15× and transparent to 1× in 160ms, already
// at its final turn, and not at all under reduced motion (DESIGN.md,
// Motion).

/** The orange price sticker with the film's (or the step's) number:
 * `size` 34px on the case, 26px in the compact list. */
export function PriceSticker({
  children,
  compact = false,
  className = '',
}: {
  children: ReactNode
  compact?: boolean
  className?: string
}) {
  return (
    <span
      className={`inline-grid shrink-0 -rotate-8 place-items-center rounded-round bg-sticker-orange font-display text-on-sticker tabular-nums ring-2 ring-surface ${
        compact ? 'size-[26px] text-price-compact' : 'size-[34px] text-price'
      } ${className}`}
    >
      {children}
    </span>
  )
}

/** TROCAR and JÁ VI: the sticker type at 15px. */
const BIG = 'text-[15px]/none font-extrabold tracking-[0.06em]'

const KINDS = {
  /** Yellow NOVO, on a film that came in: on the Cartaz, with this
   * version; on the swipe and the ranking, after her last Voto (#380). */
  new: 'rotate-9 bg-sticker-yellow px-sm pt-xs pb-[5px] text-sticker text-on-sticker',
  /** Pink TROCAR, slapped on the cover. */
  swap: `-rotate-9 bg-sticker-pink px-md pt-[7px] pb-xs text-on-sticker ${BIG}`,
  /** Green SIM, on the Link da Sessão's card dragged to the right (#275);
   * the card dragged to the left gets the pink of TROCAR, since a não is
   * one. */
  yes: `rotate-9 bg-sticker-green px-md pt-[7px] pb-xs text-on-sticker ${BIG}`,
  /** JÁ VI of every Presente: no sticker colour, a 2px ink outline. */
  seen: `-rotate-9 border-2 border-ink bg-surface px-md pt-[5px] pb-2xs text-ink ${BIG}`,
  /** ESCOLHA DO APP (#1001): the price's orange as an outline, on the
   * surface, so it never reads as a state of the film. */
  pick: '-rotate-6 border-2 border-sticker-orange bg-surface px-sm pt-xs pb-[5px] text-sticker text-ink',
} as const

/** A state sticker: NOVO, TROCAR, SIM, JÁ VI or ESCOLHA DO APP. */
export function Sticker({
  kind,
  children,
  className = '',
}: {
  kind: keyof typeof KINDS
  children: ReactNode
  className?: string
}) {
  return (
    <span
      className={`inline-block rounded-cover font-display uppercase motion-safe:animate-stick ${KINDS[kind]} ${className}`}
    >
      {children}
    </span>
  )
}

/** The word on the NOVO sticker. */
export const NEW_STICKER = 'novo'

/** The yellow NOVO sticker, for any film that came in (#380): the Cartaz
 * card, the swipe and the ranking place it the same way. */
export function NewSticker({ className = '' }: { className?: string }) {
  return (
    <Sticker kind="new" className={className}>
      {NEW_STICKER}
    </Sticker>
  )
}

/** Escolha do app (#1001): the seal's word and what it means, said beside
 * it, since a hover `title` never opens on the phone. */
export const APP_PICK = {
  seal: 'escolha do app',
  hint: 'O app poria este em primeiro; o grupo pôs outro na frente.',
} as const

/** The seal on the film the engine would have put first, when the
 * group's Ordem put another first (#1001): the Cartaz card and the Link
 * da Sessão place it. */
export function AppPickSeal({ className = '' }: { className?: string }) {
  return (
    <Sticker kind="pick" className={className}>
      {APP_PICK.seal}
    </Sticker>
  )
}
