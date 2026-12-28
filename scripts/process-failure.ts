// Never include argv, stderr, or the message of a child process error.
export function processFailure(result: {
  error?: Error
  status: number | null
  signal: string | null
}) {
  const code = (result.error as NodeJS.ErrnoException | undefined)?.code
  if (code && /^E[A-Z0-9_]+$/.test(code)) return code
  return result.status ?? result.signal ?? 'interrupted'
}
