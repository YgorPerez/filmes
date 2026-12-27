// The kinds of TV with a path to prove (#4028, spec #4020), as
// `@filmes/finder/tv-guide` tells them apart.
//
// Pure and free of Node: the app imports it from `@filmes/engine/tv-kinds`.
export const TESTED_TV_KINDS = [
  'fire-os',
  'vega-os',
  'android-tv',
  /** From 2020 on. */
  'samsung-lg',
  /** Without Google TV. */
  'chromecast',
] as const
export type TestedTvKind = (typeof TESTED_TV_KINDS)[number]

export const isTestedTvKind = (value: unknown): value is TestedTvKind =>
  (TESTED_TV_KINDS as readonly unknown[]).includes(value)
