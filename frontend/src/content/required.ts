// What a server function that needs a login says without one
// (`requireOwner`, `requireAdmin`), or in a profile someone else opened (#3676):
// expected, so no Relatório de falha (#2929).

export const OWNER_REQUIRED = 'Dono required'
export const ADMIN_REQUIRED = 'admin required'
/** What the profile in use does not open (`profile-reasons.ts`): the page says why. */
export const refusedByProfile = (error: unknown) =>
  /^(borrowed|choose|other)_profile$|^child_limit$/.test(
    String((error as Error | null)?.message),
  )

const EXPECTED: unknown[] = [OWNER_REQUIRED, ADMIN_REQUIRED, 'Forbidden']

/** Refusals a page expects: a login that ended, a page of admins, a profile
 * that does not open it. No failure, on the server or on the page. */
export const isRefusal = (error: unknown) =>
  EXPECTED.includes((error as Error | null)?.message) || refusedByProfile(error)
