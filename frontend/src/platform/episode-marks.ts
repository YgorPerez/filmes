import { signingKey } from './session-link'
import { createHash } from 'node:crypto'
import { openCursor, sealCursor } from './finder-cursors'
import { markEpisodes, unmarkEpisodes, type Engine } from '@filmes/engine'
import { reply } from './app-reply'
import type { Acting } from './people'

function progressAction({ show, upTo, undo }: Record<string, unknown>) {
  if (typeof show !== 'string' || !/^tt[0-9]+$/.test(show)) return
  if (typeof undo === 'string' && upTo === undefined) return { show, undo }
  if (typeof upTo === 'string' && undo === undefined) return { show, upTo }
}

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
  const { show, upTo, undo } = action
  const by = {
    person: owner.person,
    author: { name: owner.name, email: owner.email },
  }
  // Bind the exact additions to this account and show. An undo never accepts a caller's episode list.
  const bound = 'mark:' + account + '\0' + owner.person + '\0' + show
  if (undo !== undefined) {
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
    ? episodeReceipt(bound, [show, upTo], requestId)
    : undefined
  const result = await engine.run(markEpisodes({ ...by, show, upTo, receipt }))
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
