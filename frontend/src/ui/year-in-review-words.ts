import { STATS_KIND_PARAM, type StatsKind } from '@filmes/finder/stats-kind'
import type { YearHighlights } from '@filmes/engine'
import { REVIEW, reviewTitle } from '@filmes/finder/stats-review'
import { yearInReviewTitle } from './page-pending'

/** The image to share (#628), on the page that shares it. */
export const YEAR_IN_REVIEW_SHARE = {
  share: 'Compartilhar',
  download: 'Baixar imagem',
  /** The file the phone saves or shares, one for each kind (#3324). */
  fileName: (handle: string, year: number, kind: StatsKind) =>
    `retrospectiva-${year}-${handle}${kind === 'all' ? '' : `-${STATS_KIND_PARAM[kind]}`}.png`,
  title: yearInReviewTitle,
  failed:
    'Não deu para compartilhar a imagem. Tente de novo ou baixe a imagem.',
}

export const YEAR_IN_REVIEW = {
  title: (own: boolean, name: string, year: number) =>
    reviewTitle({ own, name, year }),
  back: 'Estatísticas',
  unavailable:
    'Não deu para ler a Retrospectiva agora. Tente de novo daqui a pouco.',
  /** A year not offered yet (#927): the current one before December 1st,
   * or one to come. */
  soon: (own: boolean, name: string, year: number) => ({
    title: `Ainda pouco em ${year}`,
    body: own
      ? `A sua Retrospectiva de ${year} ${REVIEW.soon(year)}, com o ano quase inteiro para contar.`
      : `A Retrospectiva de ${year} de ${name} ${REVIEW.soon(year)}, com o ano quase inteiro para contar.`,
    link: `Ver as Estatísticas de ${year}`,
  }),
  /** The link from a year's tab of the Estatísticas (#621). */
  link: {
    year: (year: number) => `Retrospectiva de ${year}`,
  },
}

// The titles on the Retrospectiva's share image (#628, map #586).

export type CardFormat = 'story' | 'og'

/** What the card says of a title, whichever list it came from. */
export type CardTitle = Omit<YearHighlights['top'][number], 'day'>

/** The titles the card lists: her highest Notas, else the first and the
 * last of the year. */
export const cardTitles = (
  { top, first, last }: YearHighlights,
  format: CardFormat,
): readonly CardTitle[] => {
  const titles =
    top.length > 0
      ? top
      : [first, last].filter(
          (title, i, all): title is NonNullable<typeof title> =>
            title !== null &&
            all.findIndex((other) => other?.filmId === title.filmId) === i,
        )
  return titles.slice(0, format === 'story' ? 5 : 3)
}
