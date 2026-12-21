// A login with the sign-up step given (#2534), for the tests that are not
// about the step: until a Conta gives it, `accountLogin` is no one.

import { Effect } from 'effect'
import {
  giveConsent,
  signIn,
  TERMS,
  type GoogleIdentity,
  type SignIn,
  type SignInOptions,
} from '../src/index.ts'

/** `signIn`, then the step, as she would give it on `/aceite`. */
export const signedUp = (identity: GoogleIdentity, options?: SignInOptions) =>
  Effect.flatMap(signIn(identity, options), (signed) =>
    signed.kind === 'account'
      ? Effect.as(
          giveConsent({
            account: signed.account,
            adult: true,
            terms: TERMS.version,
            visibility: 'public',
          }),
          { ...signed, consentPending: false } as SignIn,
        )
      : Effect.succeed<SignIn>(signed),
  )
