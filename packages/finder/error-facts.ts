// What a Relatório de falha says of an error (#2929): what kind it is, which of the messages every JavaScript engine has
// it brought, and where. The message itself never goes: ours and the browser's can quote a name, a title or a link.

/** Where `error` came from: each built file with its line and column, the
 * innermost first, and nothing of what the error says. */
export function stackOf(error: unknown): string[] {
  const { stack, message } = (error ?? {}) as Partial<Error>
  return (
    String(stack)
      .replace(String(message), '')
      .match(/[\w.$~-]+\.m?js:\d+:\d+/g) ?? []
  ).slice(0, 12)
}

/** Errors every engine words in its own way. */
const REASONS: [reason: string, words: RegExp][] = [
  [
    'empty_value',
    /^Cannot (?:read|set) propert|(?:undefined|null) is not an object|can't access property|(?:undefined|null) has no properties/,
  ],
  ['not_a_function', /is not a function/],
  ['not_defined', /is not defined$|^Can't find variable/],
  ['not_iterable', /is not iterable/],
  ['recursion', /^Maximum call stack|^too much recursion/],
  ['storage_full', /quota/i],
  ['database_busy', /database is (?:locked|busy)/],
  ['database_schema', /no such (?:table|column)/],
]

const CHUNK = /dynamically imported module|Importing a module script failed/
const NETWORK = /^(?:Failed to fetch|Load failed|NetworkError|network error)/
/** React's build gives its errors a number: `#418`. */
const REACT = /^Minified React error #(\d{1,4})/
/** What the server gives a page in place of an error of its own
 * (`failedRequest`). */
const SERVER = /^server_failure:([\da-f-]{36})$/

/** The message of an error the server already reported as `request`. */
export const failedRequest = (request: string) => `server_failure:${request}`

function codeOf(name: string, message: string) {
  const react = REACT.exec(message)?.[1]
  if (react) return `react_${react}`
  if (SERVER.test(message)) return 'server_error'
  if (CHUNK.test(message)) return 'chunk_missing'
  if (name === 'TypeError' && NETWORK.test(message)) return 'network_error'
  // `NotAllowedError` is `not_allowed_error`; the server knows which there are.
  return /^[A-Z][A-Za-z]{2,40}Error$/.test(name)
    ? name.replace(/(?<=[a-z])(?=[A-Z])/g, '_').toLowerCase()
    : 'error'
}

/** Whether `error` is someone who gave up, and no failure. */
export const isCancelled = (error: unknown) =>
  (error as { name?: unknown } | null | undefined)?.name === 'AbortError'

/** The error at the bottom of `error`: one that wraps another says where it
 * was wrapped, and every SQL failure would be in the same place. */
function originOf(error: unknown): unknown {
  let origin = error
  for (let depth = 0; depth < 5; depth++) {
    const cause = (origin as { cause?: unknown } | null | undefined)?.cause
    if (!stackOf(cause).length) break
    origin = cause
  }
  return origin
}

export function errorFacts(error: unknown) {
  const said = (error ?? {}) as { name?: unknown; message?: unknown }
  const message = typeof said.message === 'string' ? said.message : ''
  return {
    code: codeOf(String(said.name), message),
    reason: REASONS.find(([, words]) => words.test(message))?.[0],
    request: SERVER.exec(message)?.[1],
    stack: stackOf(originOf(error)),
  }
}
