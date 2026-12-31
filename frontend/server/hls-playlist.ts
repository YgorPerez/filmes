import { safeAddress } from './public-address'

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

function mediaKind(fields: Map<string, string>): Kind | undefined {
  const type = fields.get('TYPE')
  if ((type === 'CLOSED-CAPTIONS') !== fields.has('INSTREAM-ID')) invalid()
  if (type === 'CLOSED-CAPTIONS') return undefined
  if (type === 'SUBTITLES') return 'playlist'
  if (type !== 'AUDIO' && type !== 'VIDEO') invalid()
  return fields.has('URI') ? 'playlist' : undefined
}

function keyKind(tag: string, fields: Map<string, string>): Kind | undefined {
  const method = fields.get('METHOD')
  if (tag === '#EXT-X-KEY' && method === 'NONE' && fields.size === 1)
    return undefined
  if (method !== 'AES-128' && method !== 'SAMPLE-AES') invalid()
  return 'key'
}

function reference(tag: string, fields: Map<string, string>): Kind | undefined {
  switch (tag) {
    case '#EXT-X-MEDIA':
      return mediaKind(fields)
    case '#EXT-X-I-FRAME-STREAM-INF':
      return 'playlist'
    case '#EXT-X-MAP':
      return 'map'
    case '#EXT-X-KEY':
    case '#EXT-X-SESSION-KEY':
      return keyKind(tag, fields)
    case '#EXT-X-STREAM-INF':
    case '#EXT-X-START':
      return undefined
    default:
      return invalid()
  }
}

const yesNo = /^(?:YES|NO)$/
const language =
  /^"[a-z]{2,3}(?:-[a-z]{4})?(?:-(?:[a-z]{2}|[0-9]{3}))?(?:-(?:[a-z0-9]{5,8}|[0-9][a-z0-9]{3}))*"$/i
const codecPattern =
  /^(?:avc[13](?:\.[\da-f]{6}|\.\d+\.\d+)?|(?:hvc1|hev1)(?:\.[abc]?\d+\.[\da-f]+\.[lh]\d+(?:\.[\da-f]{1,2})*)?|(?:dvhe|dvh1|dvav|dva1|vp09|vp9)(?:\.\d+)*|av01(?:\.\d+\.\d+[mh](?:\.\d+)*)?|mp4a(?:\.[\da-f]{2}(?:\.\d+)?)?|ac-3|ec-3|ac-4|opus|flac|alac|wvtt|stpp(?:\.ttml\.im1t)?)$/i
const accessibility = new Set([
  'public.accessibility.describes-video',
  'public.accessibility.transcribes-spoken-dialog',
  'public.accessibility.describes-music-and-sound',
  'public.easy-to-read',
])

function filterCharacteristics(fields: Map<string, string>, value: string) {
  const kept = value
    .slice(1, -1)
    .split(',')
    .filter((item) => accessibility.has(item))
  if (kept.length) fields.set('CHARACTERISTICS', `"${kept.join(',')}"`)
  else fields.delete('CHARACTERISTICS')
}

const key = {
  METHOD: /^(?:AES-128|SAMPLE-AES|NONE)$/,
  URI: 'uri',
  IV: /^0[xX][\da-fA-F]{1,32}$/,
  KEYFORMAT: /^"identity"$/,
  KEYFORMATVERSIONS: /^"\d+(?:\/\d+)*"$/,
} as const
const variant = {
  BANDWIDTH: /^\d+$/,
  'AVERAGE-BANDWIDTH': /^\d+$/,
  CODECS: 'codecs',
  RESOLUTION: /^\d+x\d+$/,
  'HDCP-LEVEL': /^(?:NONE|TYPE-0|TYPE-1)$/,
  VIDEO: 'group',
  'VIDEO-RANGE': /^(?:SDR|PQ|HLG)$/,
  SCORE: /^\d+(?:\.\d+)?$/,
  'SUPPLEMENTAL-CODECS': 'codecs',
  'STABLE-VARIANT-ID': 'omit',
} as const

type Rule =
  | RegExp
  | 'uri'
  | 'group'
  | 'label'
  | 'omit'
  | 'codecs'
  | 'characteristics'
const rules: Record<string, Record<string, Rule>> = {
  '#EXT-X-KEY': key,
  '#EXT-X-SESSION-KEY': key,
  '#EXT-X-MAP': { URI: 'uri', BYTERANGE: /^"\d+(?:@\d+)?"$/ },
  '#EXT-X-START': { 'TIME-OFFSET': /^-?\d+(?:\.\d+)?$/, PRECISE: yesNo },
  '#EXT-X-I-FRAME-STREAM-INF': { ...variant, URI: 'uri' },
  '#EXT-X-STREAM-INF': {
    ...variant,
    'FRAME-RATE': /^\d+(?:\.\d+)?$/,
    AUDIO: 'group',
    SUBTITLES: 'group',
    'CLOSED-CAPTIONS': 'group',
  },
  '#EXT-X-MEDIA': {
    TYPE: /^(?:AUDIO|VIDEO|SUBTITLES|CLOSED-CAPTIONS)$/,
    URI: 'uri',
    'GROUP-ID': 'group',
    LANGUAGE: language,
    'ASSOC-LANGUAGE': language,
    NAME: 'label',
    DEFAULT: yesNo,
    AUTOSELECT: yesNo,
    FORCED: yesNo,
    'INSTREAM-ID': /^"(?:CC[1-4]|SERVICE(?:[1-9]|[1-5]\d|6[0-3]))"$/,
    CHARACTERISTICS: 'characteristics',
    CHANNELS: /^"\d+(?:\/(?:JOC|IMSA|ACMOD|BINAURAL))?"$/,
    'STABLE-RENDITION-ID': 'omit',
  },
}

// Group IDs are foreign keys within this playlist. Never forward arbitrary
// provider strings, even when they look like ordinary track names.
type Group = { id: string; names: Set<string>; hasDefault: boolean }

function registerRendition(
  group: Group,
  type: string,
  fields: Map<string, string>,
  originalName: string | undefined,
) {
  if (!originalName || group.names.has(originalName)) invalid()
  if (fields.has('FORCED') && type !== 'SUBTITLES') invalid()
  if (fields.get('DEFAULT') === 'YES') {
    if (group.hasDefault || fields.get('AUTOSELECT') === 'NO') invalid()
    group.hasDefault = true
  }
  group.names.add(originalName)
}

const isQuoted = (value: string) => value.startsWith('"') && value.length >= 3
const hasNoCaptions = (name: string, value: string) =>
  name === 'CLOSED-CAPTIONS' && value === 'NONE'

function checkCodecs(value: string) {
  for (const codec of value.slice(1, -1).split(','))
    if (!codecPattern.test(codec.trim())) invalid()
}

function renaming() {
  const labels = new Map<string, string>()
  return (fields: Map<string, string>, name: string, value: string) => {
    // Variants can switch groups while retaining the selected rendition.
    const key = `${fields.get('TYPE')}:${value}`
    const lang = fields.get('LANGUAGE')?.slice(1, -1)
    const label =
      labels.get(key) ?? `"${lang ? lang + ' ' : ''}${labels.size + 1}"`
    labels.set(key, label)
    fields.set(name, label)
  }
}

function metadata(groups: Map<string, Group>) {
  const label = renaming()
  function group(
    fields: Map<string, string>,
    name: string,
    value: string,
    originalName: string | undefined,
  ) {
    const declaration = name === 'GROUP-ID'
    const type = declaration ? fields.get('TYPE') : name
    if (!type) invalid()
    const key = `${type}:${value}`
    const known = groups.get(key) ?? {
      id: `"g${groups.size + 1}"`,
      names: new Set<string>(),
      hasDefault: false,
    }
    if (declaration) registerRendition(known, type, fields, originalName)
    groups.set(key, known)
    fields.set(name, known.id)
  }
  function rewrite(
    rule: Exclude<Rule, RegExp>,
    fields: Map<string, string>,
    name: string,
    value: string,
    originalName: string | undefined,
  ) {
    if (!isQuoted(value)) invalid()
    switch (rule) {
      case 'group':
        return group(fields, name, value, originalName)
      case 'label':
        return label(fields, name, value)
      case 'characteristics':
        return filterCharacteristics(fields, value)
      case 'omit':
        return void fields.delete(name)
      case 'codecs':
        return checkCodecs(value)
      case 'uri':
        return undefined
    }
  }
  return (tag: string, fields: Map<string, string>) => {
    const originalName = fields.get('NAME')
    if (tag === '#EXT-X-MEDIA' && !fields.has('GROUP-ID')) invalid()
    for (const [name, value] of fields) {
      const rule = rules[tag]?.[name]
      if (!rule) invalid()
      if (rule instanceof RegExp) {
        if (!rule.test(value)) invalid()
      } else if (!hasNoCaptions(name, value))
        rewrite(rule, fields, name, value, originalName)
    }
  }
}

function rewriteTag(
  line: string,
  child: IssueReference,
  sanitize: ReturnType<typeof metadata>,
) {
  const colon = line.indexOf(':')
  if (colon < 0) invalid()
  const tag = line.slice(0, colon)
  const fields = attributes(line.slice(colon + 1))
  sanitize(tag, fields)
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
  /^#EXT-X-(?:(?:VERSION|TARGETDURATION|MEDIA-SEQUENCE|DISCONTINUITY-SEQUENCE):\d+|BYTERANGE:\d+(?:@\d+)?|PLAYLIST-TYPE:(?:EVENT|VOD)|PROGRAM-DATE-TIME:\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?|INDEPENDENT-SEGMENTS|DISCONTINUITY|I-FRAMES-ONLY|GAP|ENDLIST)$/

function transform(lines: string[], newline: string, child: IssueReference) {
  const groups = new Map<string, Group>()
  const sanitize = metadata(groups)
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
  /** The next line without a tag is the address of a `kind`. */
  function expect(kind: 'playlist' | 'segment') {
    if (pending || (mode && mode !== kind)) invalid()
    pending = mode = kind
  }
  function address(line: string) {
    if (!pending) invalid()
    append(child(line, pending))
    pending = undefined
  }
  function tag(line: string) {
    const duration = /^#EXTINF:(\d+(?:\.\d+)?),/.exec(line)
    if (duration) expect('segment')
    else if (line.startsWith('#EXT-X-STREAM-INF:')) expect('playlist')
    append(
      duration ? `#EXTINF:${duration[1]},` : rewriteTag(line, child, sanitize),
    )
  }
  for (const line of lines) {
    if (!line || simpleTag.test(line)) append(line)
    else if (!line.startsWith('#')) address(line)
    else if (line.startsWith('#EXT')) tag(line)
  }
  if (pending || !mode) invalid()
  // A variant can precede its renditions.
  if ([...groups.values()].some((group) => !group.names.size)) invalid()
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
