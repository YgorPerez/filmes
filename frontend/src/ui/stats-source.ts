import type { StatsPartsPage } from '@filmes/finder/stats-parts'
import type { StatsSource } from './stats-titles'

/** Where the titles of a page that brought all of them come from. */
export const sourceHere = (
  key: string,
  titles: StatsPartsPage['titles'],
  year: number | null,
): StatsSource => ({
  scope: { own: false, name: '', kind: 'films', year },
  key: [key, String(year)],
  first: { titles, lists: {} },
  readTitles: (of) => Promise.resolve(titles[of] ?? null),
  readEntries: () => Promise.resolve(null),
})
