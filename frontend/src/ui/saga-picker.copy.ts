// The Sagas picker (#1490): the covers of the best-known Sagas, a
// name search; a tap opens the saga's sheet (#1513). She may not know the app.

export const SAGA_PICKER = {
  // The title says what a tap does, as the lead and the sheet: the films
  // come marked and she unmarks what she did not see (#1559).
  title: 'Viu uma saga? Marque de uma vez',
  lead: (name = 'você') =>
    `Toque numa saga: os filmes dela vêm marcados como vistos. Desmarque os que ${name} não viu.`,
  films: (count: number) => (count === 1 ? '1 filme' : `${count} filmes`),
  /** A cover's name for the screen reader. */
  open: (label: string, count: number) =>
    `${label}, ${count === 1 ? '1 filme' : `${count} filmes`}`,
  search: 'Buscar uma saga pelo nome',
  /** In the field, as Explorar's: the label is for the screen reader. */
  searchPlaceholder: 'Buscar uma saga, como Harry Potter',
  /** Only without the script: with it, the field searches as she types
   * (#1653). */
  searchButton: 'Buscar',
  short: 'Escreva pelo menos 2 letras.',
  none: (query: string) => `Nenhuma saga com “${query}”.`,
  famous: 'Ver as mais conhecidas',
  loading: 'Trazendo as sagas…',
  failed: 'Não deu para trazer as sagas agora.',
} as const
