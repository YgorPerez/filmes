import type { FailureCode } from '@filmes/engine/failure-codes'
import { errorCode, TOLD } from './failure-report.ts'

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

/** The message of an error the server already reported as `request`. */
export const failedRequest = (request: string) => `server_failure:${request}`

/** What kind of error it is, and the request it came from. */
function kindOf(error: unknown) {
  const { name, message } = (error ?? {}) as Partial<Error>
  const [told, react, request, chunk] = TOLD.exec(String(message)) ?? []
  const code = (): FailureCode<'request'> => {
    if (react) return `react_${Number(react)}`
    if (request) return 'server_error'
    if (chunk) return 'chunk_missing'
    if (told && name === 'TypeError') return 'network_error'
    return errorCode(name)
  }
  return { code: code(), request }
}

/** The error at the bottom of `error`: one that wraps another says where it
 * was wrapped, and every SQL failure would be in the same place. */
function originOf(error: unknown, linesOf: typeof stackOf): unknown {
  let origin = error
  for (let depth = 0; depth < 5; depth++) {
    const cause = (origin as { cause?: unknown } | null | undefined)?.cause
    if (!linesOf(cause).length) break
    origin = cause
  }
  return origin
}

/** What a report says of `error`. `linesOf` reads its stack: the app's is in
 * Hermes's own words (`bundleStack`). */
export function errorFacts(error: unknown, linesOf = stackOf) {
  const message = String((error as Partial<Error> | null | undefined)?.message)
  return {
    ...kindOf(error),
    reason: REASONS.find(([, words]) => words.test(message))?.[0],
    stack: linesOf(originOf(error, linesOf)),
  }
}
