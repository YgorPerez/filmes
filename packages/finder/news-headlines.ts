// Notícias (#3850), on a film's page on the site and the app: the Guardian's headlines about it, read as she
// comes near the section. Its terms rule them: unedited, in English, each with its byline and link, under its logo, and
// kept by nobody for a day, so no device saves them with the page (`page-cache.ts`).

/** A headline as the Guardian wrote it. */
export type NewsHeadline = {
  readonly headline: string
  readonly byline: string | null
  /** `YYYY-MM-DD`. */
  readonly date: string
  readonly url: string
  /** The address of its thumbnail, at the Guardian; nothing for an article
   * without one, and from a server from before #4537. */
  readonly photo?: string | null
}

/** How long an open page keeps them: with the 22 hours the server may have
 * had them, less than a day. */
export const NEWS_HELD_MS = 3_600_000

/** With no `failed`: a section whose list did not come goes away. */
export const TITLE_NEWS = {
  title: 'Notícias',
  /** Before the headlines: the Guardian marks no spoiler. */
  warning: 'Pode haver spoiler: as manchetes não avisam.',
  language: 'Estão em inglês, como saíram no The Guardian.',
  logo: 'Powered by The Guardian',
} as const

/** Match PairingScreen.kt's HEADLINE before offering a QR. The native check
 * remains authoritative, even for a client with a stale copy of this rule. */
const articleQr =
  /^https:\/\/www\.theguardian\.com\/[a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9_-]+)*\/?$/
export const tvHeadlines = (news: readonly NewsHeadline[]) =>
  news.filter(({ url }) => articleQr.test(url))
