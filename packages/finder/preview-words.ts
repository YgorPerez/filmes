// What a long section of a title's page says around its preview (#4517), on
// the site, the phone and the TV.

/** The words of one section. */
export type PreviewWords = {
  readonly title: string
  /** What it says when the list did not come, over "Tentar de novo". Without
   * it, a section whose list did not come goes away. */
  readonly failed?: string
}

export const PREVIEW = {
  loading: 'Carregando…',
  again: 'Tentar de novo',
  all: 'Ver tudo',
  /** Its name: a page has more than one. */
  allOf: (title: string) => `Ver tudo: ${title}`,
  close: 'Fechar',
} as const

/** How many cards a long list shows on the page; "Ver tudo" has the rest. */
export const FEW_CARDS = 12
