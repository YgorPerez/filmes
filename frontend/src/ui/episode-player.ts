import type { FilmPage, PageEpisode } from '@filmes/engine'

/** The episode in the player of her Casa that plays it, when one does. */
export function playerOf(
  page: FilmPage,
  { season, number, code, episode, runtime }: PageEpisode,
  episodeTitle: string,
  current?: string,
) {
  const playback = page.viewer?.episodePlayback
  const household = current ?? playback?.households[`${season}:${number}`]
  if (!page.viewer || !playback || !household) return undefined
  if (!season || !number || !code) return undefined
  const { backdrop, originalLanguages } = page.details
  return {
    household,
    film: page.id,
    details: { ...page, backdrop, originalLanguages, episodeTitle },
    person: page.viewer.person,
    profile: playback.profile,
    episode: { season, episode: number, code, episodeId: episode, runtime },
  }
}
