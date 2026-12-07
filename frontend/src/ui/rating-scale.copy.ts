// The words of the one 1–10 rating scale (#923).

export const RATING_SCALE = {
  /** The group's name, unless the screen gives its own. */
  label: 'Nota de 1 a 10',
  /** Each option's name. */
  option: (n: number) => `Nota ${n}`,
  low: '1 · não gostei',
  high: 'adorei · 10',
  none: 'sem Nota',
} as const
