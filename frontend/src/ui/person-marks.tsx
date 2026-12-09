// The mark of the rating screens (#148): a Nota on the orange disc of the
// chosen Nota. The Força's dots are `StrengthMark` (`ds/evidence-line.tsx`,
// #1216).

/** A Nota already given, on the orange disc of the chosen Nota. */
export function RatingDisc({ children }: { children: number }) {
  return (
    <span
      aria-hidden="true"
      className="inline-grid size-9 shrink-0 place-items-center rounded-round bg-sticker-orange font-display text-rating-disc text-on-sticker tabular-nums"
    >
      {children}
    </span>
  )
}
