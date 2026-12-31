/** The kind of a failure, without its text: that may have a path or a name. */
export function failureKind(error: unknown): string {
  const { code, name } = error as { code?: unknown; name?: unknown }
  if (typeof code === 'number') return `exit_${code}`
  if (typeof code === 'string') return code
  return typeof name === 'string' ? name : 'unknown'
}
