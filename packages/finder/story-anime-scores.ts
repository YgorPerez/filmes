import type { AnimeScores } from './title-page'

const imdb = {
  label: 'IMDb · 7,6/10',
  url: 'https://www.imdb.com/title/tt9000101/',
}
const mal = {
  label: 'MyAnimeList · 8,77/10',
  url: 'https://myanimelist.net/anime/199',
}
const aniList = {
  label: 'AniList · 86/100',
  url: 'https://anilist.co/anime/199',
}
const simkl = {
  label: 'Simkl · 8,8/10',
  url: 'https://simkl.com/anime/39079/spirited-away',
}

export const ALL_SCORES: AnimeScores = {
  visible: [imdb, mal, aniList],
  more: [simkl],
}
export const SOME_SCORES: AnimeScores = { visible: [imdb, simkl], more: [] }
