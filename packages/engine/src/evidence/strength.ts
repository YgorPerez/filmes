// Força [strength] and Tipo [kind], the two closed lists every Evidence
// carries (`evidencia/__init__.py` FORCAS and TIPOS, in English).

/** From the weakest to the strongest: the ruler moves along this order. */
export const STRENGTHS = ['weak', 'moderate', 'strong'] as const
export type Strength = (typeof STRENGTHS)[number]

export const KINDS = [
  'metadata',
  'rating',
  'stated',
  'report',
  'review',
  'guess',
] as const
export type Kind = (typeof KINDS)[number]

/** The content links of the taste path, by their `[path.weight]` keys. */
export type Link =
  | 'director'
  | 'writer'
  | 'series'
  | 'cast'
  | 'genre'
  | 'cinematography'
  | 'producer'
  | 'creator'

/** The level of an old Ajuste [adjustment], read only to fold it into
 * the elo weight of Como o app escolhe (#1300). */
export type Level = 'none' | 'low' | 'normal' | 'high'
