// The Vontade de ver [Interest] of a Cartaz film (#2965): how much the Dono wants to see it. It is kept, and sent to
// Claude, as `stars`, 1 to 5; on the screen it is a word, since five stars are a Nota's.

export const INTEREST = [
  'Nenhuma',
  'Pouca',
  'Alguma',
  'Bastante',
  'Muita',
] as const

/** "pouca vontade de ver", of a stored 2. */
export const interestText = (stars: number) =>
  `${INTEREST[stars - 1]?.toLowerCase()} vontade de ver`
