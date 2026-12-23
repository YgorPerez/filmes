/** What a Pessoa saw, counted (#2959): the engine's `SeenCounts`. */
export type SeenCounts = {
  readonly films: number
  readonly viewings: number
  readonly shows: number
}

/** How every screen says it: "48 filmes · 69 vezes · 3 séries". */
export function seenText(counts: SeenCounts) {
  const said = (n: number, one: string, many: string) =>
    `${n.toLocaleString('pt-BR')} ${n === 1 ? one : many}`
  const { films, viewings, shows } = counts
  return [
    ...(films > 0 || shows === 0 ? [said(films, 'filme', 'filmes')] : []),
    ...(films > 0 ? [said(viewings, 'vez', 'vezes')] : []),
    ...(shows > 0 ? [said(shows, 'série', 'séries')] : []),
  ].join(' · ')
}
