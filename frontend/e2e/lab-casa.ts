// The invented Casa the lab app enters by itself (#5892).
import {
  makeEngine,
  setHouseholdLogin,
  tvPosition,
  type Vars,
} from '@filmes/engine'
import { LAB_LOGIN } from '../../packages/finder/lab-sign-in.ts'

// The first four films in Bruno's unfiltered Explorar, or four off that page.
const grid = {
  four: ['tt9000601', 'tt9000701', 'tt9000103', 'tt9000602'],
  zero: ['tt9000301', 'tt9000302', 'tt9000303', 'tt9000801'],
}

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
    const variant = vars.FINDER_LAB_GRID
    if (variant === undefined) return
    if (variant !== 'zero' && variant !== 'four')
      throw new Error('FINDER_LAB_GRID must be zero or four')
    for (const film of grid[variant]) {
      const saved = await engine.run(
        tvPosition(
          { household: 'casa-do-bruno' },
          ['bruno'],
          film,
          900_000,
          [0],
          undefined,
          'bruno',
          5_400_000,
        ),
        { owner: 'bruno' },
      )
      if (saved.exitCode !== 0)
        throw new Error(`lab grid progress failed: ${saved.exitCode}`)
    }
  } finally {
    await engine.dispose()
  }
}
