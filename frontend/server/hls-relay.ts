import { createHmac, randomBytes } from 'node:crypto'
import { rewritePlaylist } from './hls-playlist'
import { headerBytes, LinkFailure } from './public-fetch'

type Issue = Parameters<typeof rewritePlaylist>[2]
type Child = { parent: string; url: string; kind: Parameters<Issue>[1] }
const children = new Map<string, Child>()
const secret = randomBytes(32)
const LIMIT = 32768
const MAX_BYTES = 1024 * 1024

export const hlsChild = (token: string) => children.get(token)

/** The parent is the only authority. A refresh reuses the same path, and
 * forgotten parents leave no usable grants. */
function register(parent: string, url: URL, kind: Child['kind']) {
  const token =
    createHmac('sha256', secret)
      .update(parent)
      .update(kind)
      .update(url.href)
      .digest('base64url') + (kind === 'playlist' ? '.m3u8' : '')
  children.delete(token)
  children.set(token, { parent, url: url.href, kind })
  if (children.size > LIMIT) children.delete(children.keys().next().value!)
  return '/api/video/' + token
}

/** Probe and delivery accept the same references. Only delivery issues paths. */
export async function readManifest(
  reply: Response,
  base: URL,
  allowRequest?: (url: URL) => boolean,
  parent?: string,
) {
  if (reply.status !== 200 || reply.headers.has('content-range')) {
    await reply.body?.cancel()
    throw new LinkFailure('status', reply.status)
  }
  const bytes = await headerBytes(reply, MAX_BYTES + 1)
  if (!bytes || bytes.length > MAX_BYTES) throw new LinkFailure('unplayable')
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
    const rewritten = rewritePlaylist(text, base, (url, kind) => {
      if (!allowRequest?.(url)) throw new LinkFailure('unsafe')
      return parent ? register(parent, url, kind) : '/api/video/probe'
    })
    return new Response(rewritten)
  } catch (error) {
    if (error instanceof LinkFailure) throw error
    throw new LinkFailure('unplayable')
  }
}
