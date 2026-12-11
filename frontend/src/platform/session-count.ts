// `POST /sessoes/nova/contar` (#1634): Pedir filme's form, as it is now,
// counted. The form is read as Recomendar reads it (`parseSessionRequest`,
// or what of it holds while a field is refused) and the count is the
// Galeria's of the Candidatos (`browseCount` with `candidates`), which the
// Cache de resultados keeps. It answers JSON and writes nothing. Server
// only.

import {
  browseCount,
  type BrowseCountRequest,
  type Outcome,
} from '@filmes/engine'
import { countRequestOf, type RequestCount } from '#/content/request-count'
import { draftOf, parseSessionRequest } from '#/content/session-request'
import { appEngine } from './engine'
import { appPoster, formPoster } from './form-post'
import type { Owner } from './owners'

/** Runs the count for the Dono `owner`. */
export type CountRun = (
  request: BrowseCountRequest,
  owner: string,
) => Promise<Outcome<{ readonly total: number }>>

/** The count as the answer: JSON, kept by no cache. */
export const countJson = (count: RequestCount) =>
  new Response(JSON.stringify(count), {
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'private, no-store',
    },
  })

/** How many Candidatos the form `request` posts leaves, for the logged-in
 * Dono; `total` is null when the engine refuses or fails (a Clima it does
 * not know), and the line then says it could not count. */
export async function sessionCountAction(
  request: Request,
  owner: Owner | null,
  count: CountRun,
  origin: string | undefined,
): Promise<Response> {
  const poster = formPoster(request, owner, origin)
  if (poster instanceof Response) return poster
  const form = await request.formData()
  const parsed = parseSessionRequest(form)
  const asked = countRequestOf('ok' in parsed ? parsed.ok : draftOf(form))
  const counted = await count(asked.request, poster.person)
  return countJson({
    total: counted.exitCode === 0 ? counted.output.total : null,
    uncounted: asked.uncounted,
    narrowing: asked.narrowing,
  })
}

/** The count for the app: the logged-in Dono, the process's engine. */
export const serveSessionCount = async (request: Request) => {
  const { owner, origin } = await appPoster(request)
  return sessionCountAction(
    request,
    owner,
    (asked, person) => appEngine().run(browseCount(asked), { owner: person }),
    origin,
  )
}
