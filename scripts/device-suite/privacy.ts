// Privacy checks for device suite results (#5893): no titles, accounts,
// addresses or keys may appear in any string field.

export type TextContext = 'general' | 'os' | 'build'

const FORBIDDEN_PATTERNS: readonly { label: string; pattern: RegExp }[] = [
  {
    label: 'title identifier',
    pattern: /(?:^|[^A-Za-z0-9])tt\d{7,8}(?![A-Za-z0-9])/i,
  },
  {
    label: 'title label',
    pattern:
      /(?:^|[^A-Za-z0-9])(?:title|movie|film|series|episode|filme|t[ií]tulo|s[eé]rie|epis[oó]dio)\s*[:=]\s*\S+/i,
  },
  {
    label: 'email address',
    pattern: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/,
  },
  {
    label: 'account label',
    pattern:
      /(?:^|[^A-Za-z0-9])(?:account|email|user(?:name)?|owner|profile|household|conta|perfil|dono)\s*[:=]\s*\S+/i,
  },
  {
    label: 'URL',
    pattern:
      /(?:^|[^A-Za-z0-9])(?:(?:https?|ftp|file|ssh|rtsp|rtmp|ws|wss):\/\/\S+|magnet:\?\S+)/i,
  },
  {
    label: 'network address',
    pattern:
      /(?:^|[^A-Za-z0-9])(?:localhost|[a-z0-9-]+(?:\.[a-z0-9-]+)+):\d{1,5}(?![0-9])/i,
  },
  {
    label: 'domain name',
    pattern:
      /(?:^|[^A-Za-z0-9])[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:cloud|com|org|net|io|dev|local|lan|internal|br)(?![A-Za-z0-9-])/i,
  },
  {
    label: 'MAC address',
    pattern: /(?:^|[^0-9a-f])(?:[0-9a-f]{2}[:-]){5}[0-9a-f]{2}(?![0-9a-f])/i,
  },
  {
    label: 'IPv6 address',
    pattern:
      /(?:^|[^0-9a-f:])(?:[0-9a-f]{1,4}:){2,7}[0-9a-f]{0,4}|(?:^|[^0-9a-f:])[0-9a-f]{1,4}::[0-9a-f:]+/i,
  },
  {
    label: 'user file path',
    pattern: /(?:\/home\/|\/Users\/|[A-Za-z]:\\Users\\)/i,
  },
  {
    label: 'auth token',
    pattern: /\b(?:Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{8,}/i,
  },
  {
    label: 'secret token',
    pattern:
      /(?:^|[^A-Za-z0-9])(?:sk-[A-Za-z0-9_-]{8,}|gh[pousr]_[A-Za-z0-9_]{8,}|github_pat_[A-Za-z0-9_]{8,}|AIza[0-9A-Za-z_-]{16,}|AKIA[0-9A-Z]{16}|xox[baprs]-[A-Za-z0-9-]{8,}|eyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,})/,
  },
  {
    label: 'secret label',
    pattern:
      /(?:^|[^A-Za-z0-9])(?:api[_-]?key|access[_-]?key|secret|token|password|passwd|auth(?:orization)?|cookie|private[_-]?key|chave)\s*[:=]\s*\S+/i,
  },
]

const HEX_SECRET_RE = /(?:^|[^0-9a-f])[0-9a-f]{32,}(?![0-9a-f])/i
const IPV4_RE =
  /(?:^|[^0-9.])(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})(?::(\d{1,5}))?(?![0-9.])/g
const OS_VERSION_PREFIX_RE = /(?:Fire OS|Android|Linux|OS)\s+$/i
const CLOCK_TIME_RE = /^\d{2}:\d{2}:\d{2}$/

function isReservedIp(a: number, b: number, c: number): boolean {
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 192 && b === 168) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 169 && b === 254) ||
    (a === 8 && b === 8 && (c === 8 || c === 4))
  )
}

function hasForbiddenIpv4(text: string, context: TextContext): boolean {
  IPV4_RE.lastIndex = 0
  let match: RegExpExecArray | null
  while ((match = IPV4_RE.exec(text)) !== null) {
    const octets = [match[1], match[2], match[3], match[4]].map(Number)
    if (octets.some((value) => value > 255)) continue
    const hasPort = match[5] !== undefined
    if (context === 'os' && !hasPort) {
      const start = match.index + (match[0].startsWith(match[1]!) ? 0 : 1)
      const before = text.slice(0, start)
      if (
        !isReservedIp(octets[0]!, octets[1]!, octets[2]!) &&
        OS_VERSION_PREFIX_RE.test(before)
      ) {
        continue
      }
    }
    return true
  }
  return false
}

/** Return the first forbidden content category found in `text`, or `null`. */
export function findForbiddenContent(
  text: string,
  context: TextContext = 'general',
): string | null {
  for (const { label, pattern } of FORBIDDEN_PATTERNS) {
    const match = pattern.exec(text)
    if (!match) continue
    if (label === 'IPv6 address' && CLOCK_TIME_RE.test(match[0].trim())) {
      continue
    }
    return label
  }
  if (hasForbiddenIpv4(text, context)) return 'IPv4 address'
  if (context !== 'build' && HEX_SECRET_RE.test(text)) return 'hex secret'
  return null
}
