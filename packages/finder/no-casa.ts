// Sua Conta on a phone that is in no Casa (#3199).
import { client } from './app-device'
import type { Screen } from './app-screens'
import type { Pages } from './use-app'

type Account = Extract<Screen, { kind: 'you' }>

/** Connects this phone to a Casa, back to Sua Conta (#3199). */
export const connectCasa =
  (open: Pages['personal']['open'], back: Account['back']) => () =>
    void open(async () => ({
      ...(await client.challenge()),
      back: { kind: 'you', back },
    }))

/** Only a phone in no Casa has the login under Sua Conta (#3199). */
export const inNoCasa = (screen: Screen): screen is Account =>
  screen.kind === 'you' && screen.back?.kind === 'login'
