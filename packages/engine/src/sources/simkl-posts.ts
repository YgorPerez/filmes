import type { ServiceChange, ServiceTitle } from './connected-service.ts'
import { field, list } from './json.ts'

// A free Simkl account has a single watch. Never ask it to open a rewatch
// session. Its episodes must be nested: an empty season means every episode.
const STATUS = {
  planned: 'plantowatch',
  watching: 'watching',
  paused: 'hold',
  left: 'dropped',
  completed: 'completed',
}
const PATH = {
  watched: 'history',
  unwatched: 'history/remove',
  state: 'add-to-list',
  unlisted: 'history/remove',
  rated: 'ratings',
  unrated: 'ratings/remove',
}
const ORDER = [
  'history/remove',
  'ratings/remove',
  'history',
  'ratings',
  'add-to-list',
]
const idOf = ({ ids }: ServiceTitle) =>
  ids.simkl
    ? { simkl: Number(ids.simkl) }
    : ids.imdb
      ? { imdb: ids.imdb }
      : null
const stamp = (at: string | null) =>
  at === null
    ? {}
    : { watched_at: at.length === 10 ? at + 'T12:00:00.000Z' : at }

function itemOf(group: readonly ServiceChange[]) {
  const first = group[0]!
  const ids = idOf(first.title)
  const episodes = group.filter((change) => change.title.kind === 'episode')
  if (episodes.length) {
    const seasons = [...Map.groupBy(episodes, (c) => c.title.season ?? 1)].map(
      ([number, changes]) => ({
        number,
        episodes: [
          ...new Map(
            changes.map((c) => [
              c.title.number,
              {
                number: c.title.number,
                ...(c.change === 'watched' && stamp(c.at)),
              },
            ]),
          ).values(),
        ],
      }),
    )
    return { ids, seasons }
  }
  // An anime film is of Simkl's anime catalogue, where a whole title sent with
  // no status is only put in `watching` (#5177).
  if (first.change === 'watched')
    return { ids, ...stamp(first.at), status: STATUS.completed }
  if (first.change === 'rated')
    return {
      ids,
      rating: first.rating,
      ...(first.at && { rated_at: first.at }),
    }
  if (first.change === 'state') return { ids, to: STATUS[first.state] }
  return { ids }
}

export function simklPosts(changes: readonly ServiceChange[]) {
  const leftOut: ServiceChange[] = []
  const groups = new Map<string, ServiceChange[]>()
  for (const change of changes) {
    const { title } = change
    const ids = idOf(title)
    if (
      !ids ||
      (title.kind === 'episode' &&
        (!title.number ||
          (!title.anime && title.season === undefined) ||
          !['watched', 'unwatched'].includes(change.change))) ||
      // Of a whole show, one means every episode, and the other all of it.
      (title.kind === 'show' &&
        (change.change === 'watched' || change.change === 'unwatched'))
    ) {
      leftOut.push(change)
      continue
    }
    const key = JSON.stringify([PATH[change.change], title.kind, ids])
    const group = groups.get(key) ?? []
    group.push(change)
    groups.set(key, group)
  }
  const posts = []
  for (const path of ORDER) {
    const due = [...groups.values()].filter(
      (group) => PATH[group[0]!.change] === path,
    )
    for (let i = 0; i < due.length; i += 100) {
      const batch = due.slice(i, i + 100)
      const body = Object.fromEntries(
        [
          ...Map.groupBy(batch, (g) =>
            g[0]!.title.kind === 'film' ? 'movies' : 'shows',
          ),
        ].map(([name, items]) => [name, items.map(itemOf)]),
      )
      posts.push({ path, body, changes: batch.flat() })
    }
  }
  return { posts, leftOut }
}

export function missed(response: unknown, changes: readonly ServiceChange[]) {
  const missing = field(response, 'not_found')
  const films = field(missing, 'movies')
  const shows = field(missing, 'shows')
  if (!Array.isArray(films) || !Array.isArray(shows)) return null
  if (list(field(missing, 'episodes')).length) return changes
  return changes.filter(({ title }) => {
    const own = idOf(title)
    return [...list(films), ...list(shows)].some((item) => {
      const ids = field(item, 'ids')
      if (!ids || !own) return true
      return Object.entries(own).some(
        ([base, id]) => String(field(ids, base)) === String(id),
      )
    })
  })
}
