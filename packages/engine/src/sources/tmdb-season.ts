import { Context } from 'effect'

export interface EpisodeDetails {
  readonly synopsisLanguage?: 'pt' | 'en'
  readonly directors?: readonly string[]
  readonly writers?: readonly string[]
  readonly guests?: readonly string[]
  readonly airDate?: string
  readonly year?: number
  readonly title?: string
  readonly synopsis?: string
  readonly still?: string
}

/** What a page's read of a season left for the next one: her page does not
 * wait for the English of a season it already has in Portuguese. */
export interface SeasonRead {
  /** The answers asked for in this read. */
  readonly asked: Set<string>
  /** The English is still on its way. */
  englishLater: boolean
}

export const PageSeason = Context.Reference<SeasonRead | undefined>(
  '@filmes/engine/sources/PageSeason',
  { defaultValue: () => undefined },
)

// The daily job waits for the new calendar. A page with a cached one never does.
export const RefreshSeasons = Context.Reference<boolean>(
  '@filmes/engine/sources/RefreshSeasons',
  { defaultValue: () => false },
)
