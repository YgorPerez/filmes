import {
  cancelHouseholdLink,
  readHouseholdAccess,
  readHouseholdPassword,
  shareHousehold,
  type Engine,
  type EngineError,
  type Outcome,
} from '@filmes/engine'
import { sharedAccess } from '../../server/administration'
import { linkShown } from '../../server/household-link'
import { invalid, reply, unavailable } from './app-reply'
import { logEngineError } from './engine-log'
import { object } from './is-object'

// Entrar na Casa on the phone (#3206, spec #3166, D31), `POST
// /api/pessoal/casa` with `{ acao, casa }`: the password and the Link da Casa
// for a Dono member with her own Conta on this phone. `personalRequest` calls
// it once her `finder` token proved good. A device's token and an approval by
// code never get here. Server only.

interface Asked {
  /** The engine as her Conta. */
  readonly engine: Engine
  readonly person: string
  readonly body: unknown
  /** Whether her token still opens her Conta. */
  readonly live: () => Promise<boolean>
}

const ACTS = ['estado', 'senha', 'compartilhar', 'cancelar'] as const
type Act = (typeof ACTS)[number]
const isAct = (value: unknown): value is Act =>
  ACTS.some((known) => known === value)

/** One answer for a Casa that is not hers, one that does not exist and a
 * Pessoa who is no Dono. */
const forbidden = () => reply({ error: 'forbidden' }, 403)

export async function phoneHouseholdShare(asked: Asked) {
  const { engine, person, body, live } = asked
  if (!object(body) || !isAct(body.acao) || typeof body.casa !== 'string')
    return invalid()
  const input = { household: body.casa }
  const as = { owner: person }
  // Before anything else, whether the Casa is hers: what comes after may then
  // say what is wrong with its password.
  const access = await engine.run(readHouseholdAccess(input), as)
  if (access.exitCode !== 0) return refusal(access)
  if (body.acao === 'cancelar') {
    const cancelled = await engine.run(cancelHouseholdLink(input), as)
    return cancelled.exitCode === 0 ? reply({}) : refusal(cancelled)
  }
  const read = await secret(asked, body.acao, input, access)
  if (read instanceof Response) return read
  // Last, with no await after it: a token revoked meanwhile gets nothing.
  return (await live()) ? reply(read) : reply({ error: 'unauthorized' }, 401)
}

async function secret(
  { engine, person }: Asked,
  act: Exclude<Act, 'cancelar'>,
  input: { household: string },
  access: Parameters<typeof sharedAccess>[0],
) {
  const as = { owner: person }
  if (act === 'estado') {
    const read = sharedAccess(access)
    return read.opened ? { access: read.status } : unavailable()
  }
  if (act === 'senha') {
    const password = await engine.run(readHouseholdPassword(input), as)
    return password.exitCode === 0 ? password.output : refusal(password)
  }
  const link = await engine.run(shareHousehold(input), as)
  return link.exitCode === 0 ? linkShown(link.output) : refusal(link)
}

function refusal(outcome: Outcome<unknown>) {
  if (outcome.exitCode === 0) return unavailable()
  const { code, reason } = outcome.output.error as EngineError
  if (code === 'unknown_household' || reason === 'not_owner') return forbidden()
  if (code === 'invalid_usage') return reply({ error: 'refused' }, 409)
  logEngineError(outcome)
  return unavailable()
}
