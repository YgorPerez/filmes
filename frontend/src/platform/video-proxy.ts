// Who may read a video through the Finder (#3619): the browser of the Conta or
// of the Casa that opened it, signed in now. `server/video-proxy.ts` reads it.
import {
  householdViewer,
  personViewer,
  streamVideo,
  videoOf,
} from '../../server/video-proxy'
import { clientNetworkHash, currentActor } from './owners'
import { serverEnv } from './server-env'
import { tvVideoViewer } from './web-tv'
import { openHousehold } from './shared-browsers'

/** No session, somebody else's video, or one that is over or never was. */
function refused(status: 401 | 403 | 404) {
  console.warn('Finder video proxy refused', status)
  return new Response(null, {
    status,
    headers: { 'cache-control': 'no-store' },
  })
}

/** Whose videos the browser that asks may play. A Casa's plays the Casa's, and
 * those of the profile it has open (#3679). */
async function viewersOf(request: Request) {
  const owner = await currentActor(request)
  const hers = owner ? [personViewer(owner.person)] : []
  if (owner && !owner.casa) return hers
  const household = openHousehold(request)
  return household === undefined ? hers : [...hers, householdViewer(household)]
}

export async function serveVideo(request: Request, token: string) {
  const began = performance.now()
  const proof = request.headers.get('x-finder-video')
  const origin = serverEnv().APP_ORIGIN
  const viewers = proof ? ['device:' + proof] : await viewersOf(request)
  let video = videoOf(token)
  if (origin && video?.viewer.startsWith('cast:')) {
    const { castVideoViewer } = await import('./cast')
    const cast = await castVideoViewer(request, origin)
    video = videoOf(token)
    if (cast) viewers.push(cast)
  }
  const tv =
    origin &&
    video &&
    tvVideoViewer(request, origin, '/api/video/' + video.parent)
  if (tv) viewers.push(tv)
  if (viewers.length === 0) return refused(401)
  if (!video) return refused(404)
  if (!viewers.includes(video.viewer)) return refused(403)
  return streamVideo(video.token, request, clientNetworkHash(request), began)
}
