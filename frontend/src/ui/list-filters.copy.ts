// The words of the list filters' sheet (#989), the same in the Galeria and
// in Nova Sessão.

export const LIST_FILTERS = {
  groups: {
    genres: 'Gênero',
    moods: 'Clima',
    decades: 'Década',
    services: 'Onde assistir',
    countries: 'País',
    languages: 'Idioma original',
    awards: 'Prêmio',
    curatedLists: 'Lista curada',
    tags: 'Tag',
    people: 'Diretor ou ator',
  },
  decadeOf: (year: number) =>
    year >= 2000 ? `Anos ${year}` : `Anos ${String(year).slice(2)}`,
  nominees: (award: string) => `${award} (indicados)`,
  findTag: 'Buscar tag',
  findPerson: 'Buscar diretor ou ator',
  /** The toast after a tap on the band took a filter out. */
  removed: (label: string) => `Tirei ${label}.`,
  removedExcluded: (label: string) => `Tirei sem ${label}.`,
  undo: 'Desfazer',
  /** The plain form's disclosure, before the script runs. */
  summary: (n: number) => (n === 0 ? 'Filtros' : `Filtros · ${n}`),
  /** Nova Sessão's and Editar o pedido's section. */
  sessionTitle: 'Filtros',
  sessionLead: 'Um toque inclui, dois excluem.',
  servicesHint:
    'Assinatura, grátis ou com anúncios. O número do botão não conta este filtro. Dados: JustWatch.',
}
