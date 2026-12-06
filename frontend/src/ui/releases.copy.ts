export const RELEASES = {
  title: 'Lançamentos',
  lead: 'O que está nos cinemas do Brasil e o que estreia nos próximos três meses, com a sua Nota prevista nos filmes que o Catálogo tem.',
  sections: { now: 'Nos cinemas', coming: 'Chegando' },
  empty: {
    now: 'Nada nos cinemas agora.',
    coming: 'Nada estreando nos próximos meses.',
  },
  sort: { label: 'Ordenar', data: 'Data', nota: 'Nota prevista' },
  week: (monday: string) => `Semana de ${monday}`,
  predicted: (value: number) =>
    `previsto ${value.toLocaleString('pt-BR', {
      minimumFractionDigits: 1,
      maximumFractionDigits: 1,
    })}`,
  tmdb: 'no TMDB',
  tmdbLabel: (title: string) => `${title} no TMDB`,
  noSource:
    'Os lançamentos vêm do TMDB, que não respondeu agora. Tente de novo mais tarde.',
  failed: 'Não deu para ler os lançamentos agora.',
} as const
