// What waited for Google (#3203, D30 of #3166), run as she comes back: the same action the form would have run, with the
// same checks of who she is, where the form came from and what the engine lets her do. `owners.ts` keeps what was asked
// and spends it before calling this, so it runs once. Server only.

import { readHousehold, resolvePerson } from '@filmes/engine'
import type { AskedDeed, GoogleWaitPage } from '#/content/google-wait'
import { householdPath } from '#/content/session-request'
import {
  ACCOUNT_DELETION_PAGE,
  claimKeeperPath,
  personPath,
} from '#/content/paths'
import { parseAction } from '#/content/person-action'
import { appEngine } from './engine'
import {
  currentlyAsked,
  currentRightsHolder,
  type FinishAsked,
  type Owner,
  type Waiting,
} from './owners'
import { runHouseholdAction } from './households'
import { runPersonAction } from './people'
import { runAccountDeletion, runClaimKeeperAction } from './push'
import { serverEnv } from './server-env'

function run(waiting: Waiting, owner: Owner) {
  const { target } = waiting
  const headers = new Headers({ origin: waiting.origin })
  const { APP_ORIGIN } = serverEnv()
  switch (waiting.action) {
    case 'casa':
      return runHouseholdAction(
        { headers, data: waiting.input },
        target,
        owner,
        APP_ORIGIN,
      )
    case 'entregar':
      return runClaimKeeperAction(
        { headers, data: waiting.input },
        target,
        owner,
        APP_ORIGIN,
      )
    case 'excluir':
    case 'acesso':
      return runPersonAction(
        { headers, data: waiting.input },
        target,
        owner,
        APP_ORIGIN,
      )
    default:
      return null
  }
}

export const finishAsked: FinishAsked = async (waiting, owner, request) => {
  if (waiting.action === 'conta') {
    const { answer, cookie } = await runAccountDeletion(
      request,
      owner,
      waiting.input.confirm,
    )
    return { to: answer.to ?? null, cookie }
  }
  const answer = await run(waiting, owner)
  return { to: answer?.to ?? null }
}

/** What the page `/confirmar` says is about to happen, or null when nothing waits. Only names she already sees. */
export async function appGoogleWait(
  request: Request,
): Promise<GoogleWaitPage | null> {
  const [waiting, holder] = await Promise.all([
    currentlyAsked(request),
    currentRightsHolder(request),
  ])
  if (!waiting || !holder) return null
  const { id } = waiting
  const { person, name } = holder
  return { id, person, name, ...(await deedOf(waiting, holder)) }
}

async function deedOf(
  { action, target, input }: Waiting,
  owner: Owner,
): Promise<{ deed: AskedDeed; back: string }> {
  if (action === 'conta')
    return { deed: { kind: 'account' }, back: ACCOUNT_DELETION_PAGE }
  if (action === 'casa')
    return {
      deed: { kind: 'household', name: await householdName(target, owner) },
      back: householdPath(target),
    }
  const name = await personName(target, owner)
  if (action === 'entregar')
    return {
      deed: { kind: input.action === 'revogar' ? 'revokeLink' : 'link', name },
      back: claimKeeperPath(target),
    }
  const back = personPath(target, target === owner.person)
  const asked = parseAction(input)
  switch (asked?.kind) {
    case 'grant':
      return { deed: { kind: 'grant', name, email: asked.email }, back }
    case 'revoke':
      return { deed: { kind: 'revoke', name }, back }
    case 'dropKeeper': {
      const keeper = await personName(asked.keeper, owner)
      return { deed: { kind: 'dropKeeper', name, keeper }, back }
    }
    default:
      return { deed: { kind: 'person', name }, back }
  }
}

async function personName(slug: string, owner: Owner) {
  const found = await appEngine().run(resolvePerson(slug), {
    owner: owner.person,
  })
  return found.exitCode === 0 ? found.output.name : `@${slug}`
}

async function householdName(slug: string, owner: Owner) {
  const found = await appEngine().run(readHousehold({ household: slug }), {
    owner: owner.person,
  })
  return found.exitCode === 0 ? found.output.name : slug
}
