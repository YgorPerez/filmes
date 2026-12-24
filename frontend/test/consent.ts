// The app's accounts with the sign-up step given at each login (#2534), for
// the tests of the login that are not about the step. The step's own tests
// use `accountsFromEngine` as it is.

import type { Engine } from '@filmes/engine'
import { signedUp } from '../../packages/engine/test/consent.ts'
import { accountsFromEngine, type AccountDirectory } from '#/platform/owners'

export const consentingAccounts = (engine: Engine): AccountDirectory => ({
  ...accountsFromEngine(engine),
  signIn: async (identity, options) => {
    const outcome = await engine.run(signedUp(identity, options))
    return outcome.exitCode === 0 ? outcome.output : null
  },
})
