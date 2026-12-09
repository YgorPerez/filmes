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
  /** The Clima group in Nova Sessão's and Editar o pedido's sheet: the
   * page's Clima chips pull the order, these keep or take out (#1040). */
  sessionMoods: 'Só de um Clima, ou nada dele',
  /** Under it: the page's picks, which the group does not repeat. */
  sessionMoodsHint: (picked: readonly string[]) =>
    picked.length === 0
      ? 'Os Climas da página só põem os filmes deles na frente. Aqui, incluir deixa só o Clima e excluir tira.'
      : `Na página: ${picked.join(', ')}, que só vêm na frente. Aqui, incluir deixa só o Clima e excluir tira.`,
  servicesHint:
    'Assinatura, grátis ou com anúncios. Cada filme é conferido no serviço depois que você aplica, então a conta é um máximo. Dados: JustWatch.',
}
