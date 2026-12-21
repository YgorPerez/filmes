// Loaded only by the server of `webrtc-signaling.e2e.ts` (#2574): the
// Casa's torrent addons answer from here, never the network, so the real
// resolver chooses a torrent and grants the Finder's tracker. A film's
// torrent is the one the test wrote to `torrent-<film>` beside the data
// folder (the seeder's infoHash is only known once it seeds): one line,
// `<infoHash> <wss tracker or nothing>`. Torrentio lists it; the other
// addons list nothing.
import { existsSync, readFileSync } from 'node:fs'

const real = globalThis.fetch
globalThis.fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : String(input))
  const stream = /\/stream\/movie\/(tt\d+)\.json$/u.exec(url.pathname)
  if (!stream || url.hostname === 'localhost') return real(input, init)
  const file = `${process.env.DATA_REPO_PATH}/../torrent-${stream[1]}`
  if (url.hostname !== 'torrentio.strem.fun' || !existsSync(file))
    return Response.json({ streams: [] })
  const [infoHash, tracker] = readFileSync(file, 'utf8').trim().split(' ')
  return Response.json({
    streams: [
      {
        name: 'Torrentio\n720p',
        title: 'clip.webm\n👤 3',
        infoHash,
        fileIdx: 0,
        behaviorHints: { filename: 'clip.webm' },
        sources: tracker ? ['tracker:' + tracker] : [],
      },
    ],
  })
}
