import { safeAddress } from './direct-http'

type Kind = 'playlist' | 'segment' | 'key' | 'map'
type Issue = (url: URL, kind: Kind) => string

function invalid(): never {
  throw new Error('Invalid HLS playlist')
}

// Consume the entire list so a malformed or duplicate URI cannot slip through.
function attributes(list: string) {
  const values = new Map<string, string>()
  const field = /([A-Z0-9-]+)=("[^"]*"|[^,"\s]+)(,|$)/y
  while (field.lastIndex < list.length) {
    const match = field.exec(list)
    if (!match || values.has(match[1])) invalid()
    values.set(match[1], match[2])
  }
  if (!list || list.endsWith(',')) invalid()
  return values
}

function reference(tag: string, fields: Map<string, string>): Kind | undefined {
  switch (tag) {
    case '#EXT-X-MEDIA': {
      const type = fields.get('TYPE')
      if (type === 'CLOSED-CAPTIONS') return undefined
      if (type === 'SUBTITLES') return 'playlist'
      if (type !== 'AUDIO' && type !== 'VIDEO') invalid()
      return fields.has('URI') ? 'playlist' : undefined
    }
    case '#EXT-X-I-FRAME-STREAM-INF':
      return 'playlist'
    case '#EXT-X-MAP':
      return 'map'
    case '#EXT-X-KEY':
    case '#EXT-X-SESSION-KEY': {
      const method = fields.get('METHOD')
      if (tag === '#EXT-X-KEY' && method === 'NONE' && fields.size === 1)
        return undefined
      if (method !== 'AES-128' && method !== 'SAMPLE-AES') invalid()
      if (fields.has('KEYFORMAT') && fields.get('KEYFORMAT') !== '"identity"')
        invalid()
      return 'key'
    }
    case '#EXT-X-STREAM-INF':
    case '#EXT-X-START':
      return undefined
    default:
      return invalid()
  }
}

const allowedFields = new Set([
  'TYPE',
  'URI',
  'GROUP-ID',
  'LANGUAGE',
  'ASSOC-LANGUAGE',
  'NAME',
  'DEFAULT',
  'AUTOSELECT',
  'FORCED',
  'INSTREAM-ID',
  'CHARACTERISTICS',
  'CHANNELS',
  'BANDWIDTH',
  'AVERAGE-BANDWIDTH',
  'CODECS',
  'RESOLUTION',
  'FRAME-RATE',
  'HDCP-LEVEL',
  'AUDIO',
  'VIDEO',
  'SUBTITLES',
  'CLOSED-CAPTIONS',
  'VIDEO-RANGE',
  'METHOD',
  'IV',
  'KEYFORMAT',
  'KEYFORMATVERSIONS',
  'BYTERANGE',
  'TIME-OFFSET',
  'PRECISE',
  'SCORE',
  'SUPPLEMENTAL-CODECS',
  'STABLE-VARIANT-ID',
  'STABLE-RENDITION-ID',
])

function rewriteTag(line: string, child: IssueReference) {
  const colon = line.indexOf(':')
  if (colon < 0) invalid()
  const tag = line.slice(0, colon)
  const fields = attributes(line.slice(colon + 1))
  for (const [name, value] of fields) {
    if (!allowedFields.has(name)) invalid()
    if (name !== 'URI' && (value.includes('//') || value.includes('{$')))
      invalid()
  }
  const kind = reference(tag, fields)
  const uri = fields.get('URI')
  if (kind) {
    if (!uri?.startsWith('"')) invalid()
    fields.set('URI', `"${child(uri.slice(1, -1), kind)}"`)
  } else if (uri) invalid()
  return (
    tag + ':' + [...fields].map(([name, value]) => name + '=' + value).join(',')
  )
}

type IssueReference = (uri: string, kind: Kind) => string

const simpleTag =
  /^#EXT-X-(?:(?:VERSION|TARGETDURATION|MEDIA-SEQUENCE|DISCONTINUITY-SEQUENCE):\d+|BYTERANGE:\d+(?:@\d+)?|PLAYLIST-TYPE:(?:EVENT|VOD)|PROGRAM-DATE-TIME:[0-9T:.+Z-]+|INDEPENDENT-SEGMENTS|DISCONTINUITY|I-FRAMES-ONLY|GAP|ENDLIST)$/

function transform(lines: string[], newline: string, child: IssueReference) {
  const output: string[] = []
  let bytes = 0
  function append(line: string) {
    bytes += Buffer.byteLength(line) + (output.length ? newline.length : 0)
    if (bytes > 4 * 1024 * 1024) invalid()
    output.push(line)
  }
  append('#EXTM3U')
  let pending: 'playlist' | 'segment' | undefined
  let mode: 'playlist' | 'segment' | undefined
  for (const line of lines) {
    if (!line || simpleTag.test(line)) {
      append(line)
    } else if (!line.startsWith('#')) {
      if (!pending) invalid()
      append(child(line, pending))
      pending = undefined
    } else if (line.startsWith('#EXT')) {
      const duration = /^#EXTINF:(\d+(?:\.\d+)?),/.exec(line)
      const variant = line.startsWith('#EXT-X-STREAM-INF:')
      if (duration || variant) {
        if (pending) invalid()
        pending = variant ? 'playlist' : 'segment'
        if (mode && mode !== pending) invalid()
        mode = pending
      }
      append(duration ? `#EXTINF:${duration[1]},` : rewriteTag(line, child))
    }
  }
  if (pending || !mode) invalid()
  return output.join(newline)
}

function issuePath(issue: Issue, url: URL, kind: Kind) {
  let path: string
  try {
    path = issue(url, kind)
  } catch {
    // The issuer's error may contain a signed URL.
    throw new Error('HLS child issuance failed')
  }
  if (!/^\/(?!\/)[^\s"\\#\p{Cc}]+$/u.test(path)) invalid()
  return path
}

/** The relay supplies the final URL and enforces network policy on each hop. */
export function rewritePlaylist(text: string, base: URL, issue: Issue): string {
  const finalUrl = safeAddress(base.href)
  if (!finalUrl || Buffer.byteLength(text) > 1024 * 1024) invalid()
  const newline = text.includes('\r\n') ? '\r\n' : '\n'
  const lines = text.split(newline, 32769)
  if (lines.length > 32768 || lines.shift() !== '#EXTM3U') invalid()
  if (/\p{Cc}/u.test(lines.join(''))) invalid()

  // Validate before allocating grants. Keep one path for consecutive ranges
  // of the same resource so implicit offsets still address the same file.
  const paths = new Map<string, string>()
  let count = 0
  transform(lines, newline, (uri) => {
    if (++count > 8192 || !uri) invalid()
    if (/[\s"\\{}#]|%(?![\da-f]{2})/i.test(uri)) invalid()
    if (/^(?:https?:|\/\/)/i.test(uri) && !/^(?:https?:)?\/\/[^/?#]/i.test(uri))
      invalid()
    if (!safeAddress(uri, finalUrl)) invalid()
    return uri
  })
  return transform(lines, newline, (uri, kind) => {
    const url = new URL(uri, finalUrl)
    const id = kind + url.href
    const path = paths.get(id) ?? issuePath(issue, url, kind)
    paths.set(id, path)
    return path
  })
}
