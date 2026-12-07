export const RELEASES = {
  title: 'Lançamentos',
  lead: 'Nos cinemas do Brasil e estreando nos próximos três meses. A estrela é a sua Nota prevista.',
  sections: { now: 'Nos cinemas', coming: 'Chegando' },
  empty: {
    now: 'Nada nos cinemas agora.',
    coming: 'Nada estreando nos próximos meses.',
  },
  sort: { label: 'Ordenar', data: 'Data', nota: 'Nota prevista' },
  count: (n: number) => (n === 1 ? '1 filme' : `${n} filmes`),
  tmdb: 'no TMDB',
  tmdbLabel: (title: string) => `${title} no TMDB`,
  noSourceTitle: 'O TMDB não respondeu',
  noSource:
    'Os lançamentos vêm do TMDB, que não respondeu agora. Tente de novo daqui a pouco.',
  failed: 'Não deu para carregar os lançamentos agora',
  failedHint: 'Tente de novo daqui a pouco.',
} as const
