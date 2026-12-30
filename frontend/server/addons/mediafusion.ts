// MediaFusion. Where the deploy runs our own (#1934), at
// `FILMES_MEDIAFUSION_URL` (`http://filmes-mediafusion:8000/`, on the Docker
// network only the app reaches), resolution asks it; elsewhere, a public
// instance at `FILMES_MEDIAFUSION_PUBLIC_URL`, the address with its
// configuration path. With neither, it is off.
//
// Ours is asked on its public route with the configuration in the
// `encoded_user_data` header, plain JSON in base64url: live search on, so a
// title it has not seen is searched in the indexers, with bounded results.
// No debrid service, so it lists the torrents themselves. MediaFusion
// searches inside the request and drops the search when the client hangs
// up, so resolution stops waiting after a few seconds but leaves the
// request open until MediaFusion answers: a cold title takes a minute or
// more, and from then on it answers in milliseconds. Ours is asked before a
// play too (`../prewarm.ts`); the public one, which others share, is not.
import { configuredAddon, stremioAddon, type AddonOptions } from './stremio'
import { addonAddress } from './address'

/** Ask once with live search. Reserve room for six full resolution groups
 * (mxs) and two more releases than a ten-row group (mspr). These are
 * request limits, not evidence that a particular listing was truncated. */
const CONFIGURATION = Buffer.from(
  JSON.stringify({ lss: true, mxs: 72, mspr: 12 }),
).toString('base64url')

/** How long resolution waits for ours, and how long a search it started may
 * go on after that, in milliseconds. */
const WAIT = 5000
const FINISH = 180_000

/** Ours at `base`; the public one at `publicBase` when that address is
 * missing or is not an http(s) address ending in `/`; none without either. */
export function mediafusionAt(
  base: string | undefined,
  publicBase: string | undefined,
  { timeout = WAIT, finish = FINISH }: AddonOptions = {},
) {
  if (!addonAddress(base))
    return configuredAddon(
      'mediafusion',
      'FILMES_MEDIAFUSION_PUBLIC_URL',
      publicBase,
    )
  return stremioAddon('mediafusion', base, {
    timeout,
    finish,
    warm: true,
    headers: { encoded_user_data: CONFIGURATION },
  })
}

export default mediafusionAt(
  process.env.FILMES_MEDIAFUSION_URL,
  process.env.FILMES_MEDIAFUSION_PUBLIC_URL,
)
