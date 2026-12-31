// The invented Casa the lab app enters by itself (#5892).
import { makeEngine, setHouseholdLogin, type Vars } from '@filmes/engine'
import { LAB_LOGIN } from '../../packages/finder/lab-sign-in.ts'

/** Gives the Casa do Bruno of the fixture's copy in `vars` the login that the
 * lab app has. */
export async function prepareLabCasa(vars: Vars) {
  const engine = makeEngine(vars, { nightly: false })
  try {
    const { exitCode, output } = await engine.run(
      setHouseholdLogin(
        'casa-do-bruno',
        LAB_LOGIN.identifier,
        LAB_LOGIN.password,
      ),
      { owner: 'bruno' },
    )
    if (exitCode !== 0)
      throw new Error(`the lab Casa is not ready: ${JSON.stringify(output)}`)
  } finally {
    await engine.dispose()
  }
}
