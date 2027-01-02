import { constants } from 'node:os'

const knownCodes = new Set([
  ...Object.keys(constants.errno),
  'LAB_BUILD_FAILED',
  'LAB_APK_INVALID',
  'LAB_APK_UNVERIFIED',
  'source_digest_mismatch',
  'missing_release_commit',
  'release_changed',
])

/** Only known kinds and exit codes can leave the process. */
export function failureKind(error: unknown): string {
  if (!error || typeof error !== 'object') return 'unknown'
  const { code } = error as { code?: unknown }
  if (typeof code === 'number' && Number.isSafeInteger(code))
    return 'exit_' + code
  if (typeof code === 'string' && knownCodes.has(code)) return code
  if (error instanceof SyntaxError) return 'SyntaxError'
  if (error instanceof TypeError) return 'TypeError'
  if (error instanceof Error) return 'Error'
  return 'unknown'
}
