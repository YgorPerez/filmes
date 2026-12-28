// @vitest-environment happy-dom
// The titles of a studio, a country or a language, and the filtered Parecidos, as the phone reads them (#3818, #3841):
// what an answer that comes late may change.
import { receiveFailures } from '@filmes/finder/failure-report'
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'
import type {
  FacetAnswer,
  FacetTitles,
} from '../../../packages/finder/facet-titles'

type Asked = {
  body: Record<string, unknown>
  answer: PromiseWithResolvers<unknown>
}
const asked = vi.hoisted((): Asked[] => [])

vi.mock('../../../packages/finder/app-device', () => {
  const request = (_: string, body: Record<string, unknown>) => {
    const answer = Promise.withResolvers<unknown>()
    asked.push({ body, answer })
    return answer.promise
  }
  return { request, pages: { request, listen: () => () => undefined } }
})

/** By a variable: Expo's own types, which the hook's module brings, would
 * change `process.env` for the whole site. */
const HOOK = '../../../packages/finder/use-facet-titles.ts'
const { useFacetTitles } = await vi.importActual<{
  useFacetTitles: (
    facet: { kind: 'country'; id: string },
    person: string,
    filters: Record<string, string>,
    options?: {
      before?: FacetAnswer
      held?: FacetTitles
      attendees?: readonly string[]
    },
  ) => {
    titles?: FacetTitles
    last?: FacetAnswer
    failed: boolean
    more?: () => void
    reading: boolean
    stopped: boolean
    retry: () => void
  }
}>(HOOK)

beforeEach(() => void (asked.length = 0))
afterEach(cleanup)

const BRASIL = { kind: 'country', id: 'Q155' } as const

const page = (ids: string, next: string | null = null) => ({
  page: { ...BRASIL, name: 'Brasil', total: 9, shows: 0, seen: 0 },
  films: ids.split('').map((id) => ({ id, title: id })),
  groups: [],
  total: 9,
  next,
})

const DRAMA = { genero: 'Drama' }
const COMEDY = { genero: 'Comedy' }

/** The page with Drama on, its first titles read and more to come. */
async function reading() {
  const { result, rerender } = renderHook(
    ({ filters }) => useFacetTitles(BRASIL, 'iara', filters),
    { initialProps: { filters: DRAMA } },
  )
  await answers(page('ab', 'after-b'))
  return {
    now: () => ({
      ids: result.current.titles?.films.map(({ id }) => id).join(''),
      failed: result.current.failed,
      reading: result.current.reading,
      stopped: result.current.stopped,
    }),
    more: () => act(() => result.current.more?.()),
    retry: () => act(() => result.current.retry()),
    filter: (filters: { genero: string }) => rerender({ filters }),
  }
}

/** The answer to a read, the last one unless `at` says which. */
const answers = (answer: object, at = asked.length - 1) =>
  act(async () => {
    asked[at]!.answer.resolve(answer)
    await Promise.resolve()
  })
const fails = (at = asked.length - 1) =>
  act(async () => {
    asked[at]!.answer.reject(new Error('no answer'))
    await Promise.resolve()
  })

const FAILED = {
  ids: undefined,
  failed: true,
  reading: false,
  stopped: false,
}

test.each([
  ['comes', () => answers(page('c'), 1)],
  ['fails', () => fails(1)],
])(
  'the next titles of the filter she left, when that read %s late, leave the failure of the new one',
  async (_, late) => {
    const { now, more, filter, retry } = await reading()
    more()
    filter(COMEDY)
    await fails()
    expect(now()).toEqual(FAILED)
    await late()
    expect(now()).toEqual(FAILED)
    retry()
    expect(now()).toMatchObject({ failed: false })
    await answers(page('x'))
    expect(now()).toMatchObject({ ids: 'x', failed: false })
  },
)

test('each read that fails leaves its cause: the page and what follows it (#4515)', async () => {
  const told: unknown[] = []
  const stop = receiveFailures({
    leaves: async () => true,
    send: (failure) => told.push(failure),
  })
  const { more, filter } = await reading()
  more()
  await fails()
  expect(told).toHaveLength(1)
  filter(COMEDY)
  await fails()
  expect(told).toHaveLength(2)
  stop()
})

test('back on a filter, what she had asked for there before does not stop its new list', async () => {
  const { now, more, filter } = await reading()
  more()
  filter(COMEDY)
  await answers(page('x'))
  filter(DRAMA)
  await answers(page('ab', 'after-b'))
  expect(now()).toMatchObject({ ids: 'ab', reading: false })
  await fails(1)
  expect(now()).toMatchObject({ ids: 'ab', stopped: false })
})

test('back from Filtros, the header holds while the new list comes and when it fails', async () => {
  const before = page('ab')
  const { result } = renderHook(() =>
    useFacetTitles(BRASIL, 'iara', COMEDY, { before }),
  )
  expect(result.current.last).toBe(before)
  await fails()
  expect(result.current).toMatchObject({ failed: true, last: before })
  act(() => result.current.retry())
  const now = page('x')
  await answers(now)
  expect(result.current.last).toBe(now)
})

test('back from a title on the TV, every title she had read is there at once and takes the new marks (#4519)', async () => {
  const first = page('ab', 'after-b')
  const { films } = page('abcd')
  const { result } = renderHook(() =>
    useFacetTitles(BRASIL, 'iara', DRAMA, {
      held: { first, films, next: 'after-d' },
    }),
  )
  const ids = () => result.current.titles?.films.map(({ id }) => id).join('')
  expect(ids()).toBe('abcd')
  const seen = page('ab', 'after-b')
  await answers({ ...seen, page: { ...seen.page, seen: 1 } })
  expect(ids()).toBe('abcd')
  expect(result.current.last?.page?.seen).toBe(1)
})

test('it asks for everyone watching, and for her alone as before (#4519)', () => {
  const asks = (attendees: string[]) => {
    renderHook(() => useFacetTitles(BRASIL, 'iara', {}, { attendees }))
    return asked.at(-1)!.body
  }
  expect(asks(['iara', 'teo'])).toMatchObject({ attendees: ['iara', 'teo'] })
  expect(asks(['iara'])).not.toHaveProperty('attendees')
})
