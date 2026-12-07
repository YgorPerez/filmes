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
  /** The order of each role's films. */
  order: 'Ordem dos filmes',
  newest: 'Mais novos',
  byVotes: 'Mais votados',
  /** The new Sessão with the name in "Com" (#650, #930). */
  newSession: (name: string) => `Nova Sessão com ${name}`,
  count: (n: number) => (n === 1 ? '1 filme' : `${n} filmes`),
  billing: (place: number) => `${place}º no elenco`,
  rated: (value: number) => `sua nota: ${value} de 10`,
  seen: 'você já viu',
  you: 'Você e este nome',
  levels: { none: 'nada', low: 'pouco', normal: 'normal', high: 'muito' },
  adjustment: (role: string, level: string) =>
    `Seu Ajuste de ${role.toLowerCase()}: ${level}`,
  statement: (text: string) => `Você disse: “${text}”`,
  unavailableTitle: 'Esta página não abriu agora',
  unavailable:
    'O site teve um problema, e ele ficou registrado. Tente de novo em instantes.',
  unknown: {
    title: 'Esse nome não está no Catálogo',
    lead: 'Ninguém com esse endereço dirigiu, escreveu ou atuou num filme do Catálogo, ou o endereço veio cortado.',
    home: 'Voltar a Explorar',
  },
} as const
