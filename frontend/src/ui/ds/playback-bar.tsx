/** How far she got in the title, over the foot of its picture: `fraction` is the engine's (`playbackPositions`), only strictly
 * between 0 and 1; without it, no bar. */
export function PlaybackBar({ fraction }: { fraction?: number }) {
  if (fraction === undefined) return null
  return (
    <span className="absolute inset-x-0 bottom-0 h-1 bg-line">
      <span
        className="block h-full bg-brand"
        style={{ width: Math.min(99, fraction * 100) + '%' }}
      />
      <span className="sr-only">
        assistido {Math.min(99, Math.max(1, Math.round(fraction * 100)))}%
      </span>
    </span>
  )
}
