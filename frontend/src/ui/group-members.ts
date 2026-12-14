import type { ReportLevel } from '@filmes/engine'
import { ratingText } from './ds/nota'
import { personColors } from '@filmes/engine/person-colors'
import type { GroupStatsPage } from '#/platform/group-stats'

const count = (n: number) => n.toLocaleString('pt-BR')

/** "Bruno", "Bruno e Iara", "Bruno, Iara e Teo". */
const together = (names: readonly string[]) =>
  names.length <= 1
    ? names.join('')
    : `${names.slice(0, -1).join(', ')} e ${names.at(-1)}`

/** A share of 0 to 1 as a whole percent: "75%". */
export const percent = (share: number) => `${Math.round(share * 100)}%`

/** The Dono who looks, first among the names (#1096). */
export const YOU = 'você'

/** A name at the start of a label: "Você", not "você". */
export const capitalized = (text: string) =>
  text.charAt(0).toUpperCase() + text.slice(1)

export const GROUP_STATS = {
  /** "Estatísticas de Iara e Teo"; with the Dono who looks, "Suas
   * estatísticas com Iara" (#1096). */
  title: (names: readonly string[]) =>
    names[0] !== YOU
      ? `Estatísticas de ${together(names)}`
      : names.length === 1
        ? 'Suas estatísticas'
        : `Suas estatísticas com ${together(names.slice(1))}`,
  lead: (names: readonly string[]) =>
    names.length === 1
      ? `As Sessões em que ${names[0]} esteve, de todos os tempos: o que pediu, o que viu e quem puxou a escolha.`
      : `As Sessões que ${together(names)} dividiram, de todos os tempos: o que pediram, o que viram e quem puxou a escolha.`,
  unavailable:
    'Não deu para ler as estatísticas agora. Tente de novo daqui a pouco.',
  empty: (names: readonly string[]) =>
    names.length === 1
      ? `${capitalized(names[0] ?? '')} ainda não esteve em nenhuma Sessão.`
      : `${capitalized(together(names))} ainda não dividiram uma Sessão.`,
  newSession: 'Pedir filme',
  tiles: {
    sessions: (n: number) => (n === 1 ? 'Sessão' : 'Sessões'),
    told: (n: number) => (n === 1 ? 'contada' : 'contadas'),
    chosen: (n: number) => (n === 1 ? 'filme escolhido' : 'filmes escolhidos'),
    /** The lists per Sessão as the redos after the first, in whole
     * numbers (#1428): "4,3 listas por Sessão" was the app's word. */
    redos: (versionsPerSession: number) => {
      const n = Math.max(0, Math.round(versionsPerSession - 1))
      return n === 0
        ? 'Em média, cada Sessão ficou com a primeira lista.'
        : `Cada Sessão precisou, em média, de ${count(n)} ${n === 1 ? 'refazer' : 'refazeres'}.`
    },
  },
  chosen: {
    title: 'Filmes escolhidos',
    lead: 'O filme de cada Sessão contada, a mais recente primeiro.',
    none: 'Nenhuma Sessão contada ainda. Conte como foi, e o filme escolhido aparece aqui.',
    caption: 'Filmes escolhidos, com a reação de cada um',
    untitled: 'Filme sem título',
    pickedBy: (names: readonly string[]) => `puxou: ${together(names)}`,
    reaction: (rating: number | null, reaction: ReportLevel | null) =>
      rating !== null
        ? ratingText(rating)
        : reaction === null
          ? 'sem reação'
          : { liked: 'gostou', neutral: 'neutro', disliked: 'não gostou' }[
              reaction
            ],
  },
  pickedBy: {
    title: 'Puxou a escolha',
    lead: 'Quem pôs o filme escolhido em primeiro na Ordem, ou, sem Ordem, quem mais gostava dele. No empate, conta para cada um.',
    caption: 'Filmes escolhidos que cada um puxou',
  },
  swapped: {
    title: 'Mais trocados',
    lead: 'Os filmes trocados em mais Sessões.',
    caption: 'Filmes trocados, em quantas Sessões',
    by: (names: readonly string[]) => `trocado por ${together(names)}`,
  },
  moods: {
    title: 'Climas pedidos',
    caption: 'Climas, em quantas Sessões',
  },
  constraints: {
    title: 'Restrições pedidas',
    caption: 'Restrições, em quantas Sessões',
  },
  satisfaction: {
    title: 'Satisfação',
    lead: 'Depois de cada Sessão contada, quanto cada um gostou das últimas Sessões em grupo, de 0 a 100%. Quem fica atrás pesa mais na próxima escolha.',
    caption: 'Satisfação de cada um depois de cada Sessão contada',
    head: 'Sessão',
  },
  bets: {
    title: 'Apostas',
    lead: 'De cada Aposta mostrada que teve resultado: quantas acertaram.',
    rate: (successes: number, failures: number, rate: number) =>
      `${percent(rate)} · ${count(successes)} ${successes === 1 ? 'acerto' : 'acertos'}, ${count(failures)} ${failures === 1 ? 'fracasso' : 'fracassos'}`,
    none: 'sem Aposta com resultado',
  },
  compatibility: {
    title: 'Compatibilidade',
    lead: 'Quanto as Notas de cada par concordam, nos filmes a que os dois deram Nota.',
    caption: 'Compatibilidade de cada par',
    corner: 'Pessoa',
    cell: (agreement: number, shared: number) =>
      `${percent(agreement)} · ${count(shared)} ${shared === 1 ? 'filme' : 'filmes'}`,
    few: 'poucos filmes',
  },
}

export const PUBLIC_STATS = {
  back: (name: string) => name,
  /** Nothing she may show. */
  empty: (name: string) => `${name} ainda não tem nenhum filme visto.`,
  /** The Perfil's way to them. */
  link: 'Estatísticas',
} as const

// The Pessoas of a group's Estatísticas and Retrospectiva (#623, #625):
// each keeps one colour, by her slug (#1224), and her initial.
// The Dono who looks is "você" (#1233).

export interface Member {
  readonly slug: string
  readonly name: string
  readonly color: number
  readonly initial: string
}

export const membersOf = (
  people: GroupStatsPage['people'],
  viewer?: string,
): Member[] => {
  const colors = personColors(people.map((p) => p.slug))
  return people.map((p) => ({
    ...p,
    name: p.slug === viewer ? YOU : p.name,
    color: colors.get(p.slug) ?? 1,
    initial: p.name.charAt(0).toUpperCase(),
  }))
}

/** Who a slug is: a member's name, else the name the page knows (a
 * Presente of a shared Session outside the group), never the slug. */
export const nameIn =
  (members: readonly Member[], names: Readonly<Record<string, string>> = {}) =>
  (slug: string) =>
    members.find((m) => m.slug === slug)?.name ?? names[slug] ?? SOMEONE

/** A Pessoa the page has no name for. */
const SOMEONE = 'outra Pessoa'
