// "Já vi a saga inteira" (#1490): the covers of the best-known Sagas, a
// name search, and one saga's films to uncheck. She may not know the app.

export const SAGA_PICKER = {
  title: 'Já vi a saga inteira',
  lead: 'Toque numa saga que você viu: os filmes dela vêm marcados, e você desmarca os que não viu.',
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
  chosenLead:
    'Desmarque os filmes que você não viu. Se quiser, dê uma nota a algum deles.',
  year: (title: string, year: number | null) =>
    year === null ? title : `${title} (${year})`,
  seen: 'já está no seu gosto',
  rate: 'Dar nota',
  rating: (film: string) => `Nota de ${film}`,
  noRating: 'Sem nota',
  done: 'Pronto',
  sending: 'Guardando…',
  nothing: 'Marque pelo menos um filme.',
  other: 'Escolher outra saga',
} as const
