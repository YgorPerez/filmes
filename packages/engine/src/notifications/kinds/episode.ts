import { Effect, Schema } from 'effect'
import { episodeCalendar } from '../../catalog/episode-calendar.ts'
import { DataStore, ENGINE_AUTHOR } from '../../data/DataStore.ts'
import { personFile } from '../../people/people.ts'
import { readJson } from './release.ts'

type Item = Effect.Success<ReturnType<typeof episodeCalendar>>['items'][number]
const History = Schema.Record(Schema.String, Schema.String)

const description = (item: Item, zone: string) => {
  const source = item.anime ? ' no Japão (Simkl)' : ''
  const time = item.time
    ? `às ${item.time} (${zone})`
    : 'sem horário confirmado'
  const label =
    item.season === null
      ? `Episódio ${item.number}`
      : `T${item.season} E${item.number}`
  return `${label}${source}, ${time}`
}

const lines = (items: Item[], zone: string) =>
  [...Map.groupBy(items, (item) => item.show).values()]
    .map(
      (group) =>
        `${group[0]!.title} · ${group.map((item) => description(item, zone)).join(' · ')}`,
    )
    .join('\n')

// Read outside the write lock. A claim survives even if every browser fails:
// at most once takes priority over retries after an uncertain delivery.
export const episodeNotice = Effect.fnUntraced(function* (
  person: string,
  today: string,
  localDay: string,
  timeZone: string,
) {
  const store = yield* DataStore
  if ((yield* store.read(personFile(person))) === null) return []
  const { items } = yield* episodeCalendar({
    viewer: person,
    followed: true,
    view: 'week',
    date: localDay,
    timeZone,
  })
  const candidates = items.filter(
    (item) => item.date === localDay && !item.watched,
  )
  if (!candidates.length) return []
  const path = `episode-notices/${person}.json`
  return yield* store.transactionFiles(
    { author: ENGINE_AUTHOR, message: `episode notices ${today}` },
    () =>
      Effect.gen(function* () {
        if ((yield* store.read(personFile(person))) === null) return []
        const history: Record<string, string> =
          (yield* readJson(path, History)) ?? {}
        if (Object.values(history).includes(today)) return []
        const fresh = candidates.filter(
          (item) =>
            !history[item.id] && !(item.outsideId && history[item.outsideId]),
        )
        const first = fresh[0]
        if (!first) return []
        const next = { ...history }
        for (const item of fresh) {
          next[item.id] = today
          if (item.outsideId) next[item.outsideId] = today
        }
        yield* store.write(path, JSON.stringify(next) + '\n')
        return [
          {
            person,
            kind: 'episode',
            session: null,
            target: 'episode' as const,
            show: first.show,
            season: first.season,
            episode: first.episode,
            title: 'Episódios de hoje',
            body: lines(fresh, timeZone),
            tag: `episode-${person}-${today}`,
          },
        ]
      }),
  )
})
