// The size a screen lays out against. React Native's window size can stay at the
// landscape width after the phone player closes (#2096), while the root view is
// always laid out at the real size, so a measured root wins over the window.
export type Size = { width: number; height: number }

export function viewportSize<T extends Size>(
  window: T,
  measured: Size | null,
): T {
  if (!measured || measured.width <= 0 || measured.height <= 0) return window
  return { ...window, width: measured.width, height: measured.height }
}

export function sameSize(a: Size | null, b: Size) {
  return !!a && a.width === b.width && a.height === b.height
}

// The catalog grid and the film page poster, by the width the page has.
export function catalogLayout(width: number, television: boolean) {
  const gutter = television ? 48 : 20
  const columns = television ? 5 : width > 600 ? 4 : 2
  return {
    gutter,
    columns,
    cardWidth: Math.floor((width - 2 * gutter - (columns - 1) * 12) / columns),
    posterWidth: Math.min(220, width * (television ? 0.24 : 0.28)),
    narrowPadding: (limit: number) => Math.max(gutter, (width - limit) / 2),
  }
}
