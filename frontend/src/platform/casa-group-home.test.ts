// The Início of a group on a Casa's browser (#4902), made while "Quem vai assistir?" is on screen. What the engine
// makes and for whom: `packages/engine/test/households/prepare-tv-home.test.ts`.

import { afterEach, expect, test, vi } from 'vite-plus/test'

vi.hoisted(() => {
  process.env['FILMES_ENGINE_TEST_STORE'] = 'sqlite'
})

import {
  type Fixture,
  useFixture,
} from '../../../packages/engine/test/fixture.ts'
import { casaSite } from '../../test/casa-site'
import { ORIGIN, PIN } from '../../test/profile-site'

const GROUP = ['bruno', 'iara']

afterEach(() => vi.restoreAllMocks())

/** A Casa's browser on its picker, and what the engine makes for it. */
async function picker(fixture: Fixture) {
  const it = await casaSite(fixture)
  const { casa, casas, scope, engine } = it
  /** Each list, then the rows a home waited for. */
  const made: string[] = []
  const running: Promise<{ exitCode: number }>[] = []
  const { run } = engine
  vi.spyOn(engine, 'run').mockImplementation((effect, options) => {
    const outcome = run(effect, {
      ...options,
      onTiming: (part) => void (part === 'finderFilms' && made.push('rows')),
    })
    running.push(outcome)
    return outcome
  })
  // The app says each list in its log.
  vi.spyOn(console, 'log').mockImplementation((line) => {
    const list = /^engine: ((?:open|prepare) \w+ \w+)/.exec(String(line))
    if (list) made.push(list[1]!)
  })
  const post = (action: string, body: BodyInit) =>
    scope.withRequestScope(() =>
      casas.serveHouseholdLogin(
        new Request(ORIGIN + '/api/casa/' + action, {
          method: 'POST',
          headers: casa.request('/').headers,
          body,
        }),
        action,
      ),
    )
  await casa.page('')
  return {
    ...it,
    made,
    prepare: (attendees: unknown, chooser: unknown = GROUP[0]) =>
      post('preparar', JSON.stringify({ attendees, chooser })),
    /** Everything asked of the engine so far, done. */
    settled: async () => {
      for (let seen = -1; seen !== running.length;) {
        seen = running.length
        await Promise.all(running)
        await new Promise(setImmediate)
      }
    },
    /** Continuar, and the page it leads to. */
    enter: async (people: string[]) => {
      const form = new URLSearchParams(people.map((id) => ['pessoa', id]))
      form.set('escolha', people[0]!)
      const { headers } = await post('escolher', form)
      const to = new URL(headers.get('location')!, ORIGIN).searchParams
      return casa.page('', to.get('sessao') ?? '')
    },
  }
}

test('a group opens on what was made while the picker was on screen', async () => {
  const plain = await picker(useFixture())
  const without = await plain.enter(GROUP)

  const { casa, casas, prepare, settled, made, enter } =
    await picker(useFixture())
  const answer = await prepare(GROUP)
  expect(answer.status).toBe(200)
  expect(await answer.json()).toEqual({})
  await settled()
  expect(made.toSorted()).toEqual(['prepare computed ok', 'rows'])
  // Nobody was picked yet.
  expect(await casa.inUse()).toBe('none')

  made.length = 0
  const view = await enter(GROUP)
  expect(made).toEqual(['open reused ok'])
  expect(view?.selected?.home).toEqual(without?.selected?.home)
  expect(view?.selected?.shelves).not.toEqual([])
  // The Sessão just opened changes them: the page asks again, behind.
  expect(view).toHaveProperty('refreshId')
  const { session } = view!.selected!
  const newer = await casa.asks((request) =>
    casas.goToProfiles(request, { person: '', session, mode: 'refresh' }),
  )
  expect(newer?.selected?.shelves).toEqual(without?.selected?.shelves)
})

test("nothing is made for a group with a PIN due, nor without the Casa's browser", async () => {
  const { casa, pin, prepare, settled, made } = await picker(useFixture())
  for (const wrong of [null, 'bruno', [{}]])
    expect((await prepare(wrong)).status).toBe(400)
  await pin('vera', PIN)
  const said = vi.spyOn(console, 'error').mockImplementation(() => {})
  const none = async (attendees: string[]) => {
    await prepare(attendees)
    await settled()
    expect(made).toEqual([])
  }
  await none(['bruno', 'vera'])
  // The log says why.
  expect(said).toHaveBeenCalledTimes(1)

  // Her PIN opened her alone: a group asks for it again.
  await casa.post('trocar', { pessoa: 'vera', pin: PIN })
  await casa.page('vera')
  expect(await casa.inUse()).toBe('vera')
  made.length = 0
  await none(['bruno', 'vera'])
  expect(await casa.inUse()).toBe('vera')

  casa.jar.clear()
  expect((await prepare(GROUP)).status).toBe(401)
})

test('a group she changes is given up for the new one, and the same one is made once', async () => {
  const { prepare, settled, made, enter } = await picker(useFixture())
  const whole = [...GROUP, 'teo']
  await prepare(GROUP)
  await prepare(GROUP)
  await prepare(whole)
  await prepare(whole)
  await settled()
  // The engine makes one at a time, and refused the second.
  expect(made.filter((of) => of.endsWith('computed ok'))).toEqual([
    'prepare computed ok',
  ])

  made.length = 0
  expect((await enter(whole))?.selected?.viewers).toHaveLength(3)
  expect(made).toEqual(['open reused ok'])
})

test("a group's Sessão makes the rows of each one in it again, before they come back", async () => {
  const { casa, settled, made, enter } = await picker(useFixture())
  await enter(GROUP)
  await settled()
  made.length = 0
  for (const person of GROUP) {
    await casa.post('trocar', { pessoa: person })
    expect((await casa.page(person))?.selected?.shelves).not.toEqual([])
  }
  expect(made).toEqual([])
})

test('a group opens with no rows made ahead, and the log says why', async () => {
  const { prepare, settled, enter, engine } = await picker(useFixture())
  await prepare(GROUP)
  await settled()
  const said = vi.spyOn(console, 'error').mockImplementation(() => {})
  const { run } = engine
  const made = vi.mocked(run).getMockImplementation()!
  // After who is in the Casa, Continuar takes the rows.
  vi.mocked(run)
    .mockImplementationOnce(made)
    .mockResolvedValueOnce({
      exitCode: 1,
      output: { error: { code: 'internal', message: 'bruno SECRET' } },
    })
  expect((await enter(GROUP))?.selected?.shelves).not.toEqual([])
  expect(said.mock.calls).toEqual([['engine: sharedShelves: internal']])
})
