import type { NameRole } from '@filmes/engine'

// The words of the name page (#474).
export const NAME_PAGE = {
  roles: {
    director: 'Direção',
    writer: 'Roteiro',
    cast: 'Elenco',
    cinematography: 'Fotografia',
    producer: 'Produção',
  } satisfies Record<NameRole, string>,
  byVotes: 'Mais votados primeiro',
  imdb: (rating: string | null, votes: string) =>
    rating ? `IMDb ${rating} · ${votes} votos` : `${votes} votos no IMDb`,
  billing: (place: number) => `${place}º no elenco`,
  rated: (value: number) => `sua nota: ${value} de 10`,
  seen: 'você já viu',
  you: 'Você e este nome',
  levels: { none: 'nada', low: 'pouco', normal: 'normal', high: 'muito' },
  adjustment: (role: string, level: string) =>
    `Seu Ajuste de ${role.toLowerCase()}: ${level}`,
  statement: (text: string) => `Você disse: “${text}”`,
  unavailable:
    'Esta página não abriu agora: o site teve um problema, e ele ficou registrado. Tente de novo em instantes.',
  unknown: {
    title: 'Esse nome não está na prateleira',
    lead: 'Ninguém com esse endereço dirigiu, escreveu ou atuou num filme do Catálogo, ou o endereço veio cortado.',
    home: 'Ir para o início',
  },
} as const
