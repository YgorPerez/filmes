import { reasonImage } from '@filmes/engine'
import { appEngine, logEngineError } from './engine'

/** A day: an image TMDB changes keeps its old address meanwhile. */
const FOUND = 'public, max-age=86400'
/** None yet, or TMDB is out: the card asks again soon. */
const MISSING = 'public, max-age=300'

const IMAGE_ID = /^(?:tt|Q|tmdb-person-)\d{1,12}$/

/** `GET /imagem/<id>` (#4527): where TMDB keeps the poster of a title or the
 * face of a person of the Catálogo. */
export async function serveReasonImage(id: string): Promise<Response> {
  const missing = new Response(null, {
    status: 404,
    headers: { 'cache-control': MISSING },
  })
  if (!IMAGE_ID.test(id)) return missing
  const outcome = await appEngine().run(reasonImage({ id }))
  if (outcome.exitCode !== 0) {
    logEngineError(outcome)
    return missing
  }
  return outcome.output === null
    ? missing
    : new Response(null, {
        status: 302,
        headers: { location: outcome.output, 'cache-control': FOUND },
      })
}
