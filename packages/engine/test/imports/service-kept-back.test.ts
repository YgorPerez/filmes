// A title that a service keeps back (`ServiceRead.withheld`, #4200) is not one that she took out.
import { Effect } from 'effect'
import { expect, test } from 'vite-plus/test'
import {
  ACCESS_REVOKED,
  personRate,
  personRatingsOf,
  type LiveService,
} from '../../src/index.ts'
import {
  FILMS,
  ok,
  person,
  rated,
  titles,
  useTwo,
  watched,
} from './two-services.ts'

const [ONE, OTHER] = FILMS as [string, string]

/** The service tells of `ONE` no more than its number, once `on`. */
const useWithholding = (service: 'simkl' | 'kitsu') => {
  const hidden = { on: false }
  const over = (live: LiveService): LiveService => {
    const { read } = live
    if (live.id !== service || !read) return live
    return {
      ...live,
      read: (...asked) =>
        Effect.map(read(...asked), (answer) =>
          answer === null || answer === ACCESS_REVOKED || !hidden.on
            ? answer
            : {
                ...answer,
                changes: answer.changes.filter(
                  ({ title }) => title.ids.imdb !== ONE,
                ),
                withheld: [`imdb:${ONE}`],
              },
        ),
    }
  }
  const two = useTwo(over)
  two.simkl.connect(person)
  two.kitsu.connect(person)
  return { hidden, ...two }
}

const rate = (
  { engine }: Pick<ReturnType<typeof useTwo>, 'engine'>,
  film: string,
  rating: number,
) => ok(engine.run(personRate({ person, ratings: [{ film, rating }] })))

test.each(['simkl', 'kitsu'] as const)(
  'a title that %s keeps back leaves nothing, and gets nothing',
  async (id) => {
    const scene = useWithholding(id)
    const { hidden, sync, seen, engine } = scene
    const service = scene[id]
    const other = scene[id === 'simkl' ? 'kitsu' : 'simkl']
    for (const film of [ONE, OTHER]) {
      service.does(person, watched(film))
      service.does(person, rated(film, 8))
    }
    await sync()
    await sync()
    expect(titles(other)).toContain(ONE)
    const before = service.list(person)
    hidden.on = true
    service.written.length = 0
    await rate(scene, ONE, 5)
    await rate(scene, OTHER, 5)
    await sync()
    await sync()
    expect(await seen([ONE, OTHER])).toBe(2)
    expect(
      await ok(engine.run(personRatingsOf({ person, films: [ONE] }))),
    ).toEqual({ [ONE]: 5 })
    const sent = service.written.flatMap(({ changes }) => changes)
    expect(sent.map(({ title }) => title.ids.imdb)).toEqual([OTHER])
    const ofOne = ({ title }: { title: { ids: { imdb?: string } } }) =>
      title.ids.imdb === ONE
    expect(service.list(person).filter(ofOne)).toEqual(before.filter(ofOne))
    expect(other.list(person)).toContainEqual(
      expect.objectContaining({ change: 'rated', rating: 5 }),
    )
  },
)
