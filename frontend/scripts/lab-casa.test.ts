import { expect, test } from 'vite-plus/test'
import { signInHousehold } from '@filmes/engine'
import { finderClient } from '../../packages/finder/client.ts'
import { backStep } from '../../packages/finder/back.ts'
import { withProgress } from '@filmes/finder/home'
import { pairedDevice } from '../test/finder'
import { LAB_LOGIN } from '../../packages/finder/lab-sign-in.ts'
import { useFixture } from '../../packages/engine/test/fixture.ts'
import { prepareLabCasa } from '../e2e/lab-casa.ts'

test('the login the lab app has opens the invented Casa, and only after the lab server prepared it', async () => {
  const fixture = useFixture()
  const { identifier, password } = LAB_LOGIN
  const enter = () => fixture.run(signInHousehold(identifier, password))
  expect((await enter()).exitCode).not.toBe(0)
  await prepareLabCasa(fixture.vars)
  expect(await enter()).toMatchObject({
    exitCode: 0,
    output: { household: 'casa-do-bruno' },
  })
})

test('the lab changes only which four progress records meet the Explore grid', async () => {
  let firstPage: string[] | undefined
  for (const variant of [undefined, 'zero', 'four']) {
    const fixture = useFixture()
    await prepareLabCasa({ ...fixture.vars, FINDER_LAB_GRID: variant })
    const { api, deviceToken } = await pairedDevice(fixture)
    const client = finderClient(async (action, body) => {
      const response = await api(action, deviceToken, body)
      expect(response.status).toBe(200)
      return response.json()
    })
    const shelf = await client.shelf('bruno')
    const points = shelf?.unfinished ?? []
    const { films } = await client.explore('bruno', {})
    const ids = films.map(({ id }) => id)
    expect(ids).toHaveLength(24)
    expect(new Set(ids).size).toBe(24)
    firstPage ??= ids
    expect(ids).toEqual(firstPage)
    expect(ids[2]).toBe('tt9000103')
    expect(new Set(points.map(({ id }) => id)).size).toBe(variant ? 4 : 0)
    expect(points).toHaveLength(variant ? 4 : 0)
    for (const point of points)
      expect(point).toMatchObject({ position: 900_000, lengthMs: 5_400_000 })

    const matches = films.flatMap((item, index) =>
      withProgress(item, points) === item ? [] : [index + 1],
    )
    expect(matches).toEqual(variant === 'four' ? [1, 2, 3, 5] : [])

    const film = films[2]!
    expect((await client.title('bruno', film.id)).id).toBe(film.id)
    const search = { query: '', films }
    const back = backStep({ kind: 'shelf', film, search }, true)
    expect(back).toMatchObject({
      step: 'show',
      to: { film: undefined, search },
    })
  }
})
