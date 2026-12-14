// Watches of a Histórico (#1743) for the stories: an app Nota with what she
// thought, one that was a Diário entry (#1744) with a Spoiler, a Letterboxd
// import and a
// "não lembro" one she keeps to herself.
import type { HistoryCard } from '#/platform/history'

export const historyCard = (
  id: string,
  film: string,
  title: string,
  fields: Partial<HistoryCard> = {},
): HistoryCard => ({
  id,
  film,
  title,
  originalTitle: null,
  year: 2014,
  kind: 'film',
  day: '2026-11-18',
  recorded: '2026-11-18',
  source: { kind: 'app', name: 'página do filme', session: null },
  rating: null,
  text: null,
  spoiler: false,
  rewatch: false,
  editable: false,
  visibility: 'public',
  target: `seen:ana.${film}`,
  facts: [id],
  poster: null,
  ...fields,
})

export const HISTORY_CARDS: readonly HistoryCard[] = [
  historyCard('vistos:farol', 'tt9000101', 'O Farol de Areia', {
    originalTitle: 'The Sand Lighthouse',
    year: 2012,
    rating: 9,
    text: 'O farol no fim.\n\nE a areia, que não para.',
    editable: true,
  }),
  historyCard('diario:cais', 'tt9000201', 'Cais 2', {
    day: '2026-11-10',
    source: { kind: 'app', name: 'diário', session: null },
    rating: 6,
    rewatch: true,
    text: 'O barco afunda no final.',
    spoiler: true,
    editable: true,
    target: 'diary:2026-11-10-1',
  }),
  historyCard('letterboxd:quermesse', 'tt9000301', 'Quermesse', {
    day: '2023-03-12',
    source: { kind: 'letterboxd', name: 'Letterboxd de Ana', session: null },
    rating: 8,
  }),
  historyCard('vistos:horas', 'tt9000102', 'As Horas Lentas', {
    day: null,
    visibility: 'private',
    editable: true,
  }),
]
