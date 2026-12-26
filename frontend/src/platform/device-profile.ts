// The profile a paired phone or TV has open (#3676, ADR 0021): one answer to
// "may this device's token act as this Pessoa of its Casa?", and what follows
// from it, whichever of `/api/pessoal` and `/api/tv` asks. Server only.

import { tvProfiles, type Engine } from '@filmes/engine'
import { CHILD_LIMIT } from '#/content/profile-reasons'
import { reply, unavailable } from './app-reply'
import { withinChild } from './child-profile'
import { logEngineError } from './engine-log'
import { borrowedActor, type Owner } from './owners'
import { ProfileRefused } from './profile-session'

export type DeviceProfile = {
  readonly owner: Owner
  /** Runs as her, opened by someone else: the engine refuses by itself what
   * takes her own sign-in. */
  readonly as: Engine
  readonly household: string
  /** The profiles of the Casa this token opens. */
  readonly unlocked: ReadonlySet<string>
}

/** The profile of `person` the device with this Casa's token has open, or the
 * refusal. Only a token the Casa no longer takes is a 401: a device signs out
 * on it. A profile that is not of the Casa is as closed as one with its PIN. */
export async function deviceProfile(
  engine: Engine,
  token: string | undefined,
  person: unknown,
): Promise<DeviceProfile | Response> {
  if (!token) return reply({ error: 'unauthorized' }, 401)
  if (typeof person !== 'string')
    return reply({ error: 'invalid_request' }, 400)
  const casa = await engine.run(tvProfiles(token))
  if (casa.exitCode !== 0) {
    if (casa.output.error.code === 'not_found')
      return reply({ error: 'unauthorized' }, 401)
    logEngineError(casa)
    return unavailable()
  }
  const { household, profiles } = casa.output
  const open = profiles.filter(({ locked }) => !locked)
  const profile = open.find((p) => p.person === person)
  if (!profile) return reply({ error: 'locked' }, 403)
  return {
    owner: borrowedActor({ person, name: profile.name }),
    as: {
      run: (effect, options) =>
        engine.run(effect, { ...options, borrowed: person }),
      dispose: engine.dispose,
    },
    household,
    unlocked: new Set(open.map((p) => p.person)),
  }
}

/** The answer of `run` within a child's limit (`child-profile.ts`). A refusal
 * goes as it is. */
export async function withinLimit(
  { as, owner }: Pick<DeviceProfile, 'as' | 'owner'>,
  asked: unknown,
  run: () => Promise<Response>,
) {
  let answer: Response | undefined
  try {
    const body = await withinChild(as, owner, asked, async () => {
      answer = await run()
      return answer.ok ? ((await answer.json()) as unknown) : null
    })
    return answer!.ok ? reply(body, answer!.status) : answer!
  } catch (error) {
    if (error instanceof ProfileRefused)
      return reply({ error: CHILD_LIMIT }, 403)
    throw error
  }
}
