import type { BrowserTranslator } from '@filmes/finder/use-translation'
export type { BrowserTranslator } from '@filmes/finder/use-translation'

/** The browser's, where it has one. */
export const browserTranslator = () =>
  (globalThis as { Translator?: BrowserTranslator }).Translator ?? null
