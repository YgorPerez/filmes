export const RELEASES = {
  title: 'Lançamentos',
  lead: 'Nos cinemas do Brasil e estreando nos próximos três meses. A estrela é a sua Nota prevista.',
  sections: { now: 'Nos cinemas', coming: 'Chegando' },
  empty: {
    now: 'Nada nos cinemas agora.',
    coming: 'Nada estreando nos próximos meses.',
  },
  /** The Ordenar button (#1543). */
  sort: {
    label: 'Ordenar',
    by: (order: string) => `Ordenar: ${order}`,
    data: 'Data',
    nota: 'Nota prevista',
  },
  /** The filter row (#1543). */
  filters: {
    genre: 'Gênero',
    where: 'Onde assistir',
    cinema: 'Cinema',
    justWatch: 'dados: JustWatch',
    predicted: 'Nota prevista',
    any: 'Tanto faz',
    atLeast: (n: number) => `${n} ou mais`,
    predictedChip: (n: number) => `Prevista ${n}+`,
    list: 'Na minha lista',
    seenAny: 'Tanto faz',
    seenYes: 'Já vi',
    seenNo: 'Não vi',
  },
  /** With Na minha lista, Já vi or Nota prevista mínima on (#1543). */
  outside: (n: number) =>
    n === 1
      ? '1 filme fora do Catálogo ficou de fora: não sabemos se você o viu nem a sua Nota prevista.'
      : `${n} filmes fora do Catálogo ficaram de fora: não sabemos se você os viu nem a sua Nota prevista.`,
  /** The filters left nothing. */
  filteredEmpty: 'Nenhum lançamento com esses filtros',
  filteredEmptyHint: 'Tire um filtro ou troque os outros.',
  clearFilters: 'Tirar os filtros',
  count: (n: number) => (n === 1 ? '1 filme' : `${n} filmes`),
  tmdb: 'no TMDB',
  tmdbLabel: (title: string) => `${title} no TMDB`,
  noSourceTitle: 'O TMDB não respondeu',
  noSource:
    'Os lançamentos vêm do TMDB, que não respondeu agora. Tente de novo daqui a pouco.',
  failed: 'Não deu para carregar os lançamentos agora',
  failedHint: 'Tente de novo daqui a pouco.',
} as const
