// The words of "Onde assistir" (#482).
export const WATCH = {
  title: 'Onde assistir',
  /** Each group of offers, as the engine's kinds go: `free` and `ads`
   * share one. */
  flatrate: 'assinatura',
  free: 'grátis ou com anúncios',
  rent: 'aluguel',
  buy: 'compra',
  /** TMDB knows the film and has no offer of it in Brazil. */
  none: 'Não achei onde assistir no Brasil.',
  /** The link out to TMDB's watch page, which sends to JustWatch. */
  more: 'ver onde assistir',
  /** For a screen reader: the link opens another site in a new tab. */
  newTab: '(abre em outra aba)',
  /** The day TMDB gave the offers (#1175): "conferido em 8 dez". */
  checked: (day: string) => `conferido em ${day}`,
  /** JustWatch's terms ask for it wherever the data shows. */
  attribution: 'dados: JustWatch',
} as const
