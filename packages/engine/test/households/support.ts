import type { Effect } from 'effect'
import { expect } from 'vite-plus/test'
import {
  type EngineServices,
  type Run,
  signIn,
  pairTv,
  personView,
  tvWatched,
} from '../../src/index.ts'
import { type Fixture } from '../fixture.ts'

export const AS_BRUNO = { owner: 'bruno' }
export const AS_VERA = { owner: 'vera' }
export const CASA = 'casa-do-bruno'
export const VILA = 'tt9050701'
export const casa = { household: CASA }
export const asBruno = <A, E>(
  fixture: Fixture,
  action: Effect.Effect<A, E, EngineServices | Run>,
) => fixture.ok(action, undefined, AS_BRUNO)

export async function signUp(f: Fixture, sub: string, name: string) {
  const email = sub + '@example.org'
  const result = await f.ok(signIn({ sub, email, name }))
  if (result.kind !== 'account') throw new Error('no account')
  return { account: result.account, owner: result.login.person }
}

export async function errorOf(outcome: ReturnType<Fixture['run']>) {
  const result = await outcome
  expect(result.exitCode).not.toBe(0)
  return result.exitCode === 0 ? null : result.output.error
}

export const member = { ...casa, person: 'iara' }
export const refuses = async (outcome: Promise<{ exitCode: number }>) =>
  expect((await outcome).exitCode).not.toBe(0)

export async function viewingFixture(f: Fixture) {
  const { deviceToken: token } = await asBruno(f, pairTv(CASA))
  const film = 'tt9000301'
  const watched = async (person = 'iara') => {
    const { seen } = await f.ok(personView(person))
    return seen.filter((entry) => entry.source === 'Finder TV')
  }
  const report = (day?: string, rating?: number) =>
    tvWatched(token, film, [{ person: 'iara', rating }], day)
  return { f, token, film, watched, report }
}
