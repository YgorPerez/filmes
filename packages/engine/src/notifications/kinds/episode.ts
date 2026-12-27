import { Effect, Schema } from 'effect'
import { episodeCalendar } from '../../catalog/episode-calendar.ts'
import { DataStore, ENGINE_AUTHOR } from '../../data/DataStore.ts'
import { personFile } from '../../people/people.ts'
import { readJson } from './release.ts'

type Item = Effect.Success<ReturnType<typeof episodeCalendar>>['items'][number]
const History = Schema.Record(Schema.String, Schema.String)

const description = (item: Item) => {
  const source = item.anime ? ' no Japão (Simkl)' : ''
  const time = item.time
    ? `às ${item.time} (Brasília)`
    : 'sem horário confirmado'
  return `T${item.season} E${item.number}${source}, ${time}`
}

const lines = (items: Item[]) =>
  [...Map.groupBy(items, (item) => item.show).values()]
    .map(
      (group) => `${group[0]!.title} · ${group.map(description).join(' · ')}`,
    )
    .join('\n')

// Read the calendar outside the write lock. Only a matched episode has a
// stable catalog destination. Claim the day and every episode before sending.
export const episodeNotice = Effect.fnUntraced(function* (
  person: string,
  today: string,
) {
  const store = yield* DataStore
  if ((yield* store.read(personFile(person))) === null) return []
  const { items } = yield* episodeCalendar({
    viewer: person,
    followed: true,
    view: 'week',
    date: today,
  })
  const candidates = items.filter(
    (item) => item.date === today && !item.watched && item.episode !== null,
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
        const fresh = candidates.filter((item) => !history[item.id])
        const first = fresh[0]
        if (!first?.episode || first.season === null) return []
        const next = { ...history }
        for (const item of fresh) next[item.id] = today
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
            body: lines(fresh),
            tag: `episode-${person}-${today}`,
          },
        ]
      }),
  )
})
