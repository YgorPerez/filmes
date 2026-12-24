import { KIND_PARAM, type StatsKind } from '#/content/paths'
import { yearInReviewTitle } from './page-pending'

/** The image to share (#628), on the page that shares it. */
export const YEAR_IN_REVIEW_SHARE = {
  share: 'Compartilhar',
  download: 'Baixar imagem',
  /** The file the phone saves or shares, one for each kind (#3324). */
  fileName: (handle: string, year: number, kind: StatsKind) =>
    `retrospectiva-${year}-${handle}${kind === 'all' ? '' : `-${KIND_PARAM[kind]}`}.png`,
  title: yearInReviewTitle,
  failed:
    'Não deu para compartilhar a imagem. Tente de novo ou baixe a imagem.',
}

export const YEAR_IN_REVIEW = {
  title: (own: boolean, name: string, year: number) =>
    own
      ? `Sua Retrospectiva de ${year}`
      : `Retrospectiva de ${year} de ${name}`,
  back: 'Estatísticas',
  unavailable:
    'Não deu para ler a Retrospectiva agora. Tente de novo daqui a pouco.',
  /** A year not offered yet (#927): the current one before December 1st,
   * or one to come. */
  soon: (own: boolean, name: string, year: number) => ({
    title: `Ainda pouco em ${year}`,
    body: own
      ? `A sua Retrospectiva de ${year} abre em 1º de dezembro de ${year}, com o ano quase inteiro para contar.`
      : `A Retrospectiva de ${year} de ${name} abre em 1º de dezembro de ${year}, com o ano quase inteiro para contar.`,
    link: `Ver as Estatísticas de ${year}`,
  }),
  /** The link from a year's tab of the Estatísticas (#621). */
  link: {
    year: (year: number) => `Retrospectiva de ${year}`,
  },
}
