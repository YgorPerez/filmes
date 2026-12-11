// "Já vi a saga inteira" (#1490): the covers of the best-known Sagas, a
// name search; a tap opens the saga's sheet (#1513). She may not know the app.

export const SAGA_PICKER = {
  title: 'Já vi a saga inteira',
  lead: (name = 'você') =>
    `Toque numa saga que ${name} viu: os filmes dela vêm marcados, e você desmarca os que ${name} não viu.`,
  films: (count: number) => (count === 1 ? '1 filme' : `${count} filmes`),
  /** A cover's name for the screen reader. */
  open: (label: string, count: number) =>
    `${label}, ${count === 1 ? '1 filme' : `${count} filmes`}`,
  search: 'Buscar uma saga pelo nome',
  searchHint: 'como Harry Potter ou O Senhor dos Anéis',
  searchButton: 'Buscar',
  searching: 'Buscando…',
  short: 'Escreva pelo menos 2 letras.',
  none: (query: string) => `Nenhuma saga com “${query}”.`,
  famous: 'Ver as mais conhecidas',
  loading: 'Trazendo as sagas…',
  failed: 'Não deu para trazer as sagas agora.',
} as const
