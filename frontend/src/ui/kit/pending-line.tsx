// What a piece waits for, in the old world's tone (#995): the shape of a
// line of text, pulsing in `surface-2` as the shelves' tapes do, never the
// word "Carregando" on screen. The words stay for the screen reader, in the
// same place, so a status or a button keeps its name.

export function PendingLine({
  label,
  width = '8rem',
}: {
  /** What waits, for the reader alone. */
  label: string
  /** The line's width: data of the piece it stands for. */
  width?: string
}) {
  return (
    <>
      <span className="sr-only">{label}</span>
      <span
        aria-hidden="true"
        style={{ width }}
        className="inline-block h-[0.9em] max-w-full animate-pulse rounded-note bg-surface-2 align-middle motion-reduce:animate-none"
      />
    </>
  )
}
