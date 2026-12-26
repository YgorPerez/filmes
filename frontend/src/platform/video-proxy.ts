// Who may read a video through the Finder (#3619): the browser of the Conta or
// of the Casa that opened it, signed in now. `server/video-proxy.ts` reads it.
import {
  householdViewer,
  personViewer,
  streamVideo,
  videoOf,
} from '../../server/video-proxy'
import { clientNetworkHash, currentActor } from './owners'
import { openHousehold } from './shared-browsers'

/** No session, somebody else's video, or one that is over or never was. */
function refused(status: 401 | 403 | 404) {
  console.warn('Finder video proxy refused', status)
  return new Response(null, {
    status,
    headers: { 'cache-control': 'no-store' },
  })
}

async function viewerOf(request: Request) {
  const owner = await currentActor(request)
  if (owner) return personViewer(owner.person)
  const household = openHousehold(request)
  return household === undefined ? null : householdViewer(household)
}

export async function serveVideo(request: Request, token: string) {
  const viewer = await viewerOf(request)
  if (!viewer) return refused(401)
  const video = videoOf(token)
  if (!video) return refused(404)
  if (video.viewer !== viewer) return refused(403)
  return streamVideo(video.token, request, clientNetworkHash(request))
}
