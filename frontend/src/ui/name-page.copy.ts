import type { NameRole } from '@filmes/engine'

// The words of the name page (#474).
import { ratingText } from './ds/nota'

const ROLES = {
  director: 'Direção',
  writer: 'Roteiro',
  cast: 'Elenco',
  cinematography: 'Fotografia',
  producer: 'Produção',
} satisfies Record<NameRole, string>

/** "dirigido por X", "com X no elenco": the name's films in a role. */
const FILMS_OF: Record<NameRole, (name: string, one: boolean) => string> = {
  director: (name, one) => `${one ? 'dirigido' : 'dirigidos'} por ${name}`,
  writer: (name, one) => `${one ? 'escrito' : 'escritos'} por ${name}`,
  cast: (name) => `com ${name} no elenco`,
  cinematography: (name) => `com fotografia de ${name}`,
  producer: (name, one) => `${one ? 'produzido' : 'produzidos'} por ${name}`,
}
export const NAME_PAGE = {
  roles: ROLES,
  /** The one list of the name's films, each once with its roles (#1232). */
  films: 'Filmes',
  /** The order of the films. */
  order: 'Ordem dos filmes',
  newest: 'Mais novos',
  byVotes: 'Mais votados',
  /** The new Sessão with the name in "Com" (#650, #930). */
  newSession: (name: string) => `Nova Sessão com ${name}`,
  /** The fold of the whole list under the shelves (#1368). */
  all: (n: number) => (n === 1 ? 'O filme' : `Todos os ${n} filmes`),
  seeAll: 'Ver todos',
  seeAllLabel: (role: string) => `Ver todos os filmes: ${role.toLowerCase()}`,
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
  rated: (value: number) => `sua nota: ${ratingText(value)}`,
  seen: 'você já viu',
  you: 'Você e este nome',
  /** Her elo weight on a role of the name, said only when it changes the
   * name's films for her: she rated a film of the name in that role, so
   * her Nota leads to its others more or less (#1598). Before, "Seus
   * pesos valem para todo nome" read the same on every name. */
  weightLine: (role: NameRole, name: string, rated: number, factor: number) => {
    const label = ROLES[role]
    const steps: Record<number, string> = {
      0: 'não conta',
      0.5: 'conta menos',
      1.5: 'conta mais',
      2: 'conta bem mais',
    }
    const intro =
      steps[factor] ?? `vale ${factor.toLocaleString('pt-BR')} vezes o padrão`
    const one = rated === 1
    const effect =
      factor === 0
        ? one
          ? 'não pesa'
          : 'não pesam'
        : `${one ? 'pesa' : 'pesam'} ${factor === 2 ? 'bem mais' : factor > 1 ? 'mais' : 'menos'}`
    const films = one ? 'sua nota em 1 filme' : `suas notas em ${rated} filmes`
    return `${label} ${intro} para você: ${films} ${FILMS_OF[role](name, one)} ${effect} na escolha dos outros.`
  },
  changeLinks: 'Mudar em Como o app escolhe',
  /** The person from TMDB (#1536): the photo's text and the birth line. */
  photo: (name: string) => `Foto de ${name}`,
  born: (date: string | null, place: string | null) =>
    date !== null && place !== null
      ? `Nasceu em ${date}, em ${place}.`
      : `Nasceu em ${date ?? place}.`,
  about: 'Sobre',
  statement: (text: string) => `Você disse: “${text}”`,
  unavailableTitle: 'A página não abriu',
  unavailable: 'O erro ficou registrado. Tente de novo daqui a pouco.',
  unknown: {
    title: 'Esse nome não está no Catálogo',
    lead: 'Ninguém com esse endereço fez um filme do Catálogo, ou o endereço veio cortado.',
    home: 'Voltar a Explorar',
  },
} as const
