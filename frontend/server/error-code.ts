// How the log names an error nobody expected: its text may carry a key, a link
// or a name, so it is never read.

/** The code or else the name of an error, of its cause first; never its
 * text. */
export function errorCode(error: unknown) {
  if (!(error instanceof Error)) return 'unknown'
  const { cause } = error
  const said = [cause, error].flatMap((one) =>
    one instanceof Error ? [(one as { code?: unknown }).code, one.name] : [],
  )
  return (
    said.find(
      (word): word is string =>
        typeof word === 'string' && /^[A-Za-z][A-Za-z0-9_]{0,49}$/.test(word),
    ) ?? 'unknown'
  )
}
