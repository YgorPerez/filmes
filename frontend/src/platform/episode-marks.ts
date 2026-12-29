import { valueOrCode } from './engine-log'
import { signingKey } from './signing-key'
import { createHash } from 'node:crypto'
import { openCursor, sealCursor } from './finder-cursors'
import {
  requestToday,
  showEpisodes,
  markEpisodes,
  unmarkEpisodes,
  type Engine,
} from '@filmes/engine'
import { reply } from './app-reply'
import type { Acting } from './people'

const TITLE = /^tt[0-9]+$/

/** What the app asks: Vi até aqui (`upTo`), the Episódios of a part (`episodes`, #4228), or to take back a mark. */
function progressAction(body: Record<string, unknown>) {
  const { show, upTo, episodes, undo } = body
  if (typeof show !== 'string' || !TITLE.test(show)) return
  if ([upTo, episodes, undo].filter((asked) => asked !== undefined).length > 1)
    return
  if (typeof undo === 'string') return { show, undo }
  if (typeof upTo === 'string') return { show, marks: { upTo } }
  if (Array.isArray(episodes) && episodes.length > 0 && episodes.every(isTitle))
    return { show, marks: { episodes: [...new Set(episodes)] } }
}

const isTitle = (id: unknown): id is string =>
  typeof id === 'string' && TITLE.test(id)

export async function changeEpisodes(
  body: Record<string, unknown>,
  engine: Engine,
  owner: Acting,
  account: string,
  key: Uint8Array,
) {
  const action = progressAction(body)
  const invalid = () => reply({ error: 'invalid_request' }, 400)
  if (!action) return invalid()
  const { show, marks, undo } = action
  const by = {
    person: owner.person,
    author: { name: owner.name, email: owner.email },
  }
  // Bind the exact additions to this account and show. An undo never accepts a caller's episode list.
  const bound = 'mark:' + account + '\0' + owner.person + '\0' + show
  if (!marks) {
    const payload = openCursor(key, bound, undo)
    const [ids, receipt] = payload?.split(':') ?? []
    if (!ids) return invalid()
    const result = await engine.run(
      unmarkEpisodes({ ...by, receipt, episodes: ids.split(',') }),
    )
    return result.exitCode === 0 ? reply({ ok: true }) : invalid()
  }
  const requestId = body.requestId
  if (requestId !== undefined && !validRequestId(requestId)) return invalid()
  const receipt = requestId
    ? episodeReceipt(bound, [show, marks.upTo ?? marks.episodes], requestId)
    : undefined
  const result = await engine.run(
    markEpisodes({ ...by, show, ...marks, receipt }),
  )
  if (result.exitCode !== 0) return invalid()
  const added = result.output.marked.map((item) => item.episode)
  const token = added.length
    ? added.join(',') + (receipt ? ':' + receipt : '')
    : null
  return reply({ ok: true, undo: sealCursor(key, bound, token) })
}

export const validRequestId = (value: unknown): value is string =>
  typeof value === 'string' && /^[a-zA-Z0-9-]{1,80}$/.test(value)
export const episodeReceipt = (actor: string, action: unknown, id: string) =>
  createHash('sha256')
    .update(JSON.stringify([actor, action, id]))
    .digest('hex')

export const episodeKey = () => signingKey(undefined, true)

/** Para ver loads just the open show's choices, under the same profile as the write. */
export async function trackingChoices(
  engine: Engine,
  person: string,
  show: string,
) {
  const result = await engine.run(showEpisodes({ show, viewer: { person } }), {
    owner: person,
  })
  const list = valueOrCode('tracking choices', result)
  if (!list) return []
  return list.episodes.flatMap(({ episode, code, title }) =>
    code ? [{ episode, code, title }] : [],
  )
}

export async function trackEpisode(
  engine: Engine,
  owner: Acting,
  body: Record<string, unknown>,
) {
  const { person, show, episode, through, requestId } = body
  if (
    person !== owner.person ||
    !isTitle(show) ||
    !isTitle(episode) ||
    typeof through !== 'boolean' ||
    !validRequestId(requestId)
  )
    return false
  // Vi is today's viewing. A batch does not claim they were all watched today.
  const today = through
    ? undefined
    : valueOrCode('tracking date', await engine.run(requestToday))
  if (today === null) return false
  const result = await engine.run(
    markEpisodes({
      person,
      show,
      finishPlayback: true,
      date: today,
      author: { name: owner.name, email: owner.email },
      receipt: episodeReceipt(
        person,
        ['track', show, episode, through],
        requestId,
      ),
      ...(through ? { upTo: episode } : { episodes: [episode] }),
    }),
    { owner: person },
  )
  return valueOrCode('track episode', result) !== null
}
