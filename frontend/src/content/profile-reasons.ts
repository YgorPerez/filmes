// Why the profile in use does not open something (#3676, #3677). Apart from
// `required.ts`, which the entry of the site reads: `refusedByProfile` there
// knows each of these.

/** It takes her own sign-in, and someone else opened her profile. */
export const BORROWED_PROFILE = 'borrowed_profile'
/** The browser is signed in, and nobody's profile is open. */
export const CHOOSE_PROFILE = 'choose_profile'
/** The page was drawn for another profile than the one open now (#3677). */
export const OTHER_PROFILE = 'other_profile'
/** The title is over the limit of the child whose profile is open (#3677). */
export const CHILD_LIMIT = 'child_limit'
