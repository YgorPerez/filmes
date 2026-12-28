// Entries of a Diário for the stories of the site and of the app (#2983): titles of the fixture, a few days apart, with
// the ones an import gave no day last. The posters are the fixture's two, with a title that has none among them.
import farol from '../../frontend/src/ui/fixture-posters/tt9000101.svg?url'
import milagres from '../../frontend/src/ui/fixture-posters/tt9000601.svg?url'
import type { HistoryWatchView } from './social-views'

const TITLES = [
  ['O Farol de Areia', 2012, farol],
  ['Milagres de Domingo', 2019, milagres],
  ['Cais', 2008, null],
  ['Noite de Inverno', 1997, farol],
  ['Aquele Querido Mês de Agosto em que Ninguém Voltou para Casa', 1998, null],
  ['Vento Sul', 2021, milagres],
  ['A Última Balsa', 1964, farol],
] as const
const RATINGS = [9, 7, null, 6, 8, 10, 5, 3] as const
const SOURCES = ['app', 'session', 'letterboxd', 'app', 'trakt'] as const
const DAY = 86_400_000
const NEWEST = Date.parse('2026-11-19T00:00:00Z')

const dayOf = (at: number) =>
  new Date(NEWEST - at * 3 * DAY).toISOString().slice(0, 10)

/** `count` entries, the newest first, and `undated` more with no day. */
export const diaryEntries = (
  count: number,
  undated = 2,
): readonly HistoryWatchView[] =>
  Array.from({ length: count + undated }, (_, at) => {
    const [title, year, poster] = TITLES[at % TITLES.length]!
    const kind = at < count ? SOURCES[at % SOURCES.length]! : 'letterboxd'
    return {
      id: `seen:${at}`,
      film: `tt${9_100_000 + (at % TITLES.length)}`,
      title,
      ...(at === 0 && { secondTitle: 'Suna no Tōdai' }),
      originalTitle: at % TITLES.length === 5 ? 'Viento Sur' : null,
      year,
      kind: 'film',
      day: at < count ? dayOf(at) : null,
      source: { kind },
      rating: RATINGS[at % RATINGS.length]!,
      text:
        at === 0
          ? 'A cena do farol apagando no fim ainda está comigo. Fotografia linda.'
          : null,
      spoiler: false,
      rewatch: at % 9 === 4,
      target: `seen:bruno.tt${9_100_000 + (at % TITLES.length)}`,
      editable: kind !== 'letterboxd',
      visibility: at % 11 === 3 ? 'private' : 'public',
      poster,
    }
  })
