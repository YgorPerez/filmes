// The words of a Casa's or a group's Retrospectiva (#625, map #586).

import { GROUP_STATS, percent } from './group-stats.copy'
import { ratingText } from './ds/nota'

/** "Bruno", "Bruno e Iara", "Bruno, Iara e Teo". */
const together = (names: readonly string[]) =>
  names.length <= 1
    ? names.join('')
    : `${names.slice(0, -1).join(', ')} e ${names.at(-1)}`

/** A 0-to-1 liking as a mean on 1 to 10: "8,5 de 10". */
const tenScale = (liking: number) => ratingText(Math.round(liking * 100) / 10)

export const GROUP_YEAR_IN_REVIEW = {
  /** The Casa's name, or the group's names. */
  title: (household: string | null, names: readonly string[], year: number) =>
    household === null
      ? `Retrospectiva de ${year} de ${together(names)}`
      : `${household}: Retrospectiva de ${year}`,
  lead: (household: string | null, names: readonly string[], year: number) =>
    household === null
      ? `O ${year} de ${together(names)} no cinema, contado pelas Sessões que dividiram.`
      : `O ${year} no cinema, contado pelas Sessões que saíram desta Casa.`,
  backToHousehold: 'Casa',
  backToGroup: 'Estatísticas do grupo',
  unavailable:
    'Não deu para ler a Retrospectiva agora. Tente de novo daqui a pouco.',
  empty: (household: string | null, names: readonly string[], year: number) =>
    household === null
      ? `${together(names)} não dividiram nenhuma Sessão em ${year}.`
      : `Nenhuma Sessão saiu desta Casa em ${year}.`,
  /** A year not offered yet (#927). */
  soon: (household: string | null, names: readonly string[], year: number) => ({
    title: `Ainda pouco em ${year}`,
    body:
      household === null
        ? `A Retrospectiva de ${year} de ${together(names)} abre em 1º de dezembro de ${year}, com o ano quase inteiro para contar.`
        : `A Retrospectiva de ${year} desta Casa abre em 1º de dezembro de ${year}, com o ano quase inteiro para contar.`,
  }),
  tiles: GROUP_STATS.tiles,
  chosen: GROUP_STATS.chosen,
  liked: {
    title: 'O filme de que mais gostaram',
    mean: (liking: number) => `média ${tenScale(liking)}`,
  },
  divided: {
    title: 'O filme que mais dividiu',
    lead: 'A maior distância entre a reação de um e a de outro.',
  },
  pickedBy: {
    title: GROUP_STATS.pickedBy.title,
    lead: 'Quem pôs o filme escolhido em primeiro na Ordem, ou, sem Ordem, quem mais gostava dele.',
    caption: GROUP_STATS.pickedBy.caption,
  },
  satisfaction: {
    title: 'Satisfação no fim do ano',
    lead: 'Depois da última Sessão contada do ano, quanto cada um gostou das últimas Sessões em grupo. Quem fica atrás pesa mais na próxima escolha.',
    value: (name: string, value: number | null) =>
      value === null
        ? `${name}: sem reação nas últimas Sessões`
        : `${name}: ${percent(value)}`,
    disagreement: (value: number) =>
      `Discordância: ${percent(value)} entre o mais e o menos satisfeito.`,
  },
  bets: GROUP_STATS.bets,
  swapped: {
    title: 'Mais trocados',
    lead: 'Os filmes trocados em mais Sessões do ano.',
    caption: GROUP_STATS.swapped.caption,
    by: GROUP_STATS.swapped.by,
  },
  /** The links to the Retrospectivas on offer, from the Casa's page and
   * the group's Estatísticas. */
  link: {
    label: 'Retrospectivas',
    year: (year: number) => `Retrospectiva de ${year}`,
  },
}
