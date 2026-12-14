import type { RequestCommand } from '#/content/session-input'
import { authorize, identity, isResult } from './form-post'
// `POST /sessoes/<id>/pedido/contar` (#1640): Editar o pedido's form, as it
// is now, counted like Pedir filme's (#1634). The form is read as its save
// reads it (`parseSessionEdit`, or what of it holds while a field is
// refused), with the kind the Session keeps, which the form shows and does
// not post. The Mantidos do not count: it counts what passes the request.
// It answers JSON and writes nothing. Server only.

import {
  browseCount,
  sessionRequestEditDraft,
  type Outcome,
} from '@filmes/engine'
import { countRequestOf } from '#/content/request-count'
import { draftOf, parseSessionEdit } from '#/content/session-request'
import { appEngine } from './engine'
import type { Owner } from './owners'
import { countResult, type CountRun } from './session-count'

/** The kind of the Session `id` as the Dono `owner` sees it; a refusal
 * when she does not see it. */
export type KindRun = (
  id: string,
  owner: string,
) => Promise<Outcome<'film' | 'show'>>

/** How many Candidatos the edit form `request` posts leaves, for the
 * logged-in Dono; `total` is null when the engine refuses or fails, or the
 * Session is not hers to see. */
export async function sessionEditCountAction(
  request: RequestCommand,
  id: string,
  owner: Owner | null,
  runs: { readonly count: CountRun; readonly kind: KindRun },
  origin: string | undefined,
) {
  const poster = authorize(request, owner, origin)
  if (isResult(poster)) return poster
  const form = request.data
  const parsed = parseSessionEdit(form)
  const fields = 'ok' in parsed ? parsed.ok : draftOf(form)
  const kind = await runs.kind(id, poster.person)
  const asked = countRequestOf({
    ...fields,
    ...(kind.exitCode === 0 && kind.output === 'show' && { kind: 'show' }),
  })
  const counted =
    kind.exitCode === 0 ? await runs.count(asked.request, poster.person) : null
  return countResult({
    total: counted?.exitCode === 0 ? counted.output.total : null,
    uncounted: asked.uncounted,
    narrowing: asked.narrowing,
  })
}

/** The edit's count for the app: the logged-in Dono, the process's engine. */
export const serveSessionEditCount = async (
  request: RequestCommand,
  id: string,
) => {
  const { owner, origin } = await identity(request.http)
  const engine = appEngine()
  return sessionEditCountAction(
    request,
    id,
    owner,
    {
      count: (asked, person) =>
        engine.run(browseCount(asked), { owner: person }),
      kind: async (session, person) => {
        const read = await engine.run(sessionRequestEditDraft(session), {
          owner: person,
        })
        return read.exitCode === 0
          ? { exitCode: 0, output: read.output.kind ?? 'film' }
          : read
      },
    },
    origin,
  )
}
