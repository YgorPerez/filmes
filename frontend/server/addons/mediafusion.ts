// MediaFusion. Where the deploy runs our own (#1934), at
// `FILMES_MEDIAFUSION_URL` (`http://filmes-mediafusion:8000/`, on the Docker
// network only the app reaches), resolution asks it; elsewhere, as in tests
// and on a laptop, the public one on ElfHosted.
//
// Ours is asked on its public route with the configuration in the
// `encoded_user_data` header, plain JSON in base64url: live search on, so a
// title it has not seen is searched in the indexers, and up to 50 streams.
// No debrid service, so it lists the torrents themselves. MediaFusion
// searches inside the request and drops the search when the client hangs
// up, so resolution stops waiting after a few seconds but leaves the
// request open until MediaFusion answers: a cold title takes a minute or
// more, and from then on it answers in milliseconds.
import { addonAddress, stremioAddon, type AddonOptions } from './stremio'

/** The public MediaFusion on ElfHosted, without a debrid service and with
 * Portuguese first. The path is the configuration MediaFusion encoded for
 * `{"language_sorting":["Portuguese","English"]}`: it holds no key. */
export const PUBLIC_MEDIAFUSION =
  'https://mediafusion.elfhosted.com/D-YgEwd1-Az2hCVNckLqwMqrsgU5KQuB5q9K4CjYJ9RkQnRug2cjubWdxkrbl-2MHdUc-p0nbx0Z1uJZB3fAYq7RVUJFZQaRWdirozDHxJ9os/'

/** Our MediaFusion's configuration: `lss` is live search, `mxs` the most
 * streams. */
const CONFIGURATION = Buffer.from(
  JSON.stringify({ lss: true, mxs: 50 }),
).toString('base64url')

/** How long resolution waits for ours, and how long a search it started may
 * go on after that, in milliseconds. */
const WAIT = 5000
const FINISH = 180_000

/** Ours at `base`, or the public one when the address is missing or is not
 * an http(s) address ending in `/`. */
export function mediafusionAt(
  base: string | undefined,
  { timeout = WAIT, finish = FINISH }: AddonOptions = {},
) {
  if (!addonAddress(base))
    return stremioAddon('mediafusion', PUBLIC_MEDIAFUSION)
  return stremioAddon('mediafusion', base, {
    timeout,
    finish,
    headers: { encoded_user_data: CONFIGURATION },
  })
}

export default mediafusionAt(process.env.FILMES_MEDIAFUSION_URL)
