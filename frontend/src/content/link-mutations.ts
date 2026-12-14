import {
  sessionLinkSearch,
  type SessionLinkSearch,
} from './session-link-address'
import { createServerFn } from '@tanstack/react-start'
import {
  joinCodeInput,
  guestJoinInput,
  nominateInput,
  pairwiseAnswerInput,
  groupPickInput,
  votesInput,
} from './link-input'
import { submit } from './mutation-call'
import { requestContext } from './mutation-context'

const joinCodeMutation = createServerFn({ method: 'POST' })
  .validator(joinCodeInput.decode)
  .handler(async ({ data }) => {
    const { serveJoinCode } = await import('#/platform/join-code')
    return serveJoinCode({ ...requestContext(), data })
  })
export const joinCodeSubmit = submit(joinCodeMutation, joinCodeInput.read)

const guestJoinMutation = createServerFn({ method: 'POST' })
  .validator(guestJoinInput.decode)
  .handler(async ({ data }) => {
    const { serveGuestJoin } = await import('#/platform/guest-link')
    return serveGuestJoin({ ...requestContext(), data })
  })
export const guestJoinSubmit = submit(guestJoinMutation, guestJoinInput.read)

const nominateMutation = createServerFn({ method: 'POST' })
  .validator(nominateInput.decode)
  .handler(async ({ data }) => {
    const { serveNominate } = await import('#/platform/nominate')
    return serveNominate({ ...requestContext(), data })
  })
export const nominateSubmit = submit(nominateMutation, nominateInput.read)

const pairwiseAnswerMutation = createServerFn({ method: 'POST' })
  .validator(pairwiseAnswerInput.decode)
  .handler(async ({ data }) => {
    const { servePairwiseAnswer } = await import('#/platform/billboard')
    return servePairwiseAnswer({ ...requestContext(), data })
  })
export const pairwiseAnswerSubmit = submit(
  pairwiseAnswerMutation,
  pairwiseAnswerInput.read,
)

const groupPickMutation = createServerFn({ method: 'POST' })
  .validator(groupPickInput.decode)
  .handler(async ({ data }) => {
    const { serveGroupPick } = await import('#/platform/pairwise')
    return serveGroupPick({ ...requestContext(), data })
  })
export const groupPickSubmit = submit(groupPickMutation, groupPickInput.read)

const votesMutation = createServerFn({ method: 'POST' })
  .validator(
    (data: {
      search: SessionLinkSearch
      input: ReturnType<typeof votesInput.read>
    }) => ({
      search: sessionLinkSearch(data.search),
      input: votesInput.decode(data.input),
    }),
  )
  .handler(async ({ data }) => {
    const { serveVotes } = await import('#/platform/billboard')
    return serveVotes({
      ...requestContext(),
      data: data.input,
      search: data.search,
    })
  })
export const votesSubmit = submit(votesMutation, (form, url) => ({
  search: sessionLinkSearch(Object.fromEntries(url.searchParams)),
  input: votesInput.read(form),
}))
