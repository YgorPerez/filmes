import { expect, test } from 'vite-plus/test'
import { signInHousehold } from '@filmes/engine'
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
