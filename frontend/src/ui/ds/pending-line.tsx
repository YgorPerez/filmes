// What a piece waits for, in the old world's tone (#995): the shape of a
// line of text, pulsing in `surface-2` as the shelves' tapes do, never the
// word "Carregando" on screen. The words stay for the screen reader, in the
// same place, so a status or a button keeps its name. `thin` is the line
// under a busy button's words (#1285): 2px in the words' own colour, faint,
// so it reads on the velvet as on the outline.

export function PendingLine({
  label,
  width = '8rem',
  thin = false,
}: {
  /** What waits, for the reader alone. */
  label: string
  /** The line's width: data of the piece it stands for. */
  width?: string
  /** A 2px line in the text's colour, under a button's words. */
  thin?: boolean
}) {
  return (
    <>
      <span className="sr-only">{label}</span>
      <span
        aria-hidden="true"
        style={{ width }}
        className={
          thin
            ? 'inline-block h-0.5 max-w-full animate-pulse rounded-full bg-current opacity-40 motion-reduce:animate-none'
            : 'inline-block h-[0.9em] max-w-full animate-pulse rounded-note bg-surface-2 align-middle motion-reduce:animate-none'
        }
      />
    </>
  )
}
