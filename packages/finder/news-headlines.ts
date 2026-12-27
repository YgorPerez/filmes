// Notícias (#3850), on a film's page on the site and the app: the Guardian's headlines about it, read once the
// section opens. Its terms rule them: unedited, in English, each with its byline and link, under its logo, and kept
// by nobody for a day, so no device saves them with the page (`page-cache.ts`).

/** A headline as the Guardian wrote it. */
export type NewsHeadline = {
  readonly headline: string
  readonly byline: string | null
  /** `YYYY-MM-DD`. */
  readonly date: string
  readonly url: string
}

export const TITLE_NEWS = {
  title: 'Notícias',
  /** Before the headlines: the Guardian marks no spoiler. */
  warning: 'Pode haver spoiler: as manchetes não avisam.',
  language: 'Estão em inglês, como saíram no The Guardian.',
  none: 'Nenhuma notícia para mostrar agora.',
  failed: 'Não deu para trazer as notícias. Feche e abra para tentar de novo.',
  loading: 'Carregando…',
  logo: 'Powered by The Guardian',
} as const

/** Match PairingScreen.kt's HEADLINE before offering a QR. The native check
 * remains authoritative, even for a client with a stale copy of this rule. */
const articleQr =
  /^https:\/\/www\.theguardian\.com\/[a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9_-]+)*\/?$/
export const tvHeadlines = (news: readonly NewsHeadline[]) =>
  news.filter(({ url }) => articleQr.test(url))
