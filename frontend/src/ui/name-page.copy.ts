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
  /** The one list of the name's films, each once with its roles (#1232). */
  films: 'Filmes',
  /** The order of the films. */
  order: 'Ordem dos filmes',
  newest: 'Mais novos',
  byVotes: 'Mais votados',
  /** The new Sessão with the name in "Com" (#650, #930). */
  newSession: (name: string) => `Nova Sessão com ${name}`,
  count: (n: number) => (n === 1 ? '1 filme' : `${n} filmes`),
  billing: (place: number) => `${place}º no elenco`,
  /** A film's roles in a sentence: "Direção, roteiro e 3º no elenco". */
  rolesLine: (parts: readonly string[]) => {
    const line =
      parts.length < 2
        ? (parts[0] ?? '')
        : `${parts.slice(0, -1).join(', ')} e ${parts.at(-1)}`
    return line.charAt(0).toUpperCase() + line.slice(1)
  },
  rated: (value: number) => `sua nota: ${value} de 10`,
  seen: 'você já viu',
  you: 'Você e este nome',
  /** The Ajuste's steps in the words of Meu gosto and Como o app escolhe
   * (#1044, #1060): one vocabulary for both scales. */
  levels: {
    none: 'não conta',
    low: 'menos',
    normal: 'padrão',
    high: 'mais',
  },
  /** Her Ajuste is per role, for every name (#1232): the page says so
   * rather than read as set for this one. */
  adjustments: (name: string, parts: readonly string[]) =>
    `Seus Ajustes valem para todo nome, não só para ${name}: ${parts.join(' · ')}.`,
  adjustment: (role: string, level: string) => `${role.toLowerCase()} ${level}`,
  changeAdjustments: 'Mudar nos Ajustes',
  statement: (text: string) => `Você disse: “${text}”`,
  unavailableTitle: 'A página não abriu',
  unavailable: 'O erro ficou registrado. Tente de novo daqui a pouco.',
  unknown: {
    title: 'Esse nome não está no Catálogo',
    lead: 'Ninguém com esse endereço fez um filme do Catálogo, ou o endereço veio cortado.',
    home: 'Voltar a Explorar',
  },
} as const
