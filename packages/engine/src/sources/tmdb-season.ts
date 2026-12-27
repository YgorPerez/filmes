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

// The daily job waits for the new calendar. A page with a cached one never does.
export const RefreshSeasons = Context.Reference<boolean>(
  '@filmes/engine/sources/RefreshSeasons',
  { defaultValue: () => false },
)
