// What a server function that needs a login says without one
// (`requireOwner`, `requireAdmin`), or in a profile someone else opened (#3676):
// expected, so no Relatório de falha (#2929).

export const OWNER_REQUIRED = 'Dono required'
export const ADMIN_REQUIRED = 'admin required'
/** It takes her own sign-in, and someone else opened her profile. */
export const BORROWED_PROFILE = 'borrowed_profile'
/** The browser is signed in, and nobody's profile is open. */
export const CHOOSE_PROFILE = 'choose_profile'
