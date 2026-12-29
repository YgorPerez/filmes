// The Termos de uso (#2533, map #2531) in force: one place for the version
// and the day it took effect. `/termos` prints them (`frontend/src/ui/terms.tsx`)
// and the sign-up step (#2534) accepts and records only this version. A text
// that changes gets a new version and date here, in the same PR. A subpath of
// its own (`@filmes/engine/terms`), so the page's bundle never loads the engine.

/** The version in force: a number that only goes up, and the day it took
 * effect (`YYYY-MM-DD`). */
export const TERMS = { version: 1, effective: '2026-12-21' } as const

/** The privacy policy's (#2532, `frontend/src/ui/privacy-policy.tsx`), the
 * same way: a change to what is kept, for how long or with whom is a new
 * version. Only the page reads it: a new one asks for no Aceite and shows no
 * notice (#3681). */
export const PRIVACY_POLICY = { version: 15, effective: '2026-12-29' } as const

/** The Termos de reprodução (#2611): before the first play in a Casa that
 * plays, her Conta accepts them. A new text is a new version, and every
 * Conta is asked again. The web dialog and the devices' screen show `text`. */
export const PLAYBACK_TERMS = {
  version: 1,
  effective: '2026-12-21',
  title: 'Antes de assistir',
  text: [
    'As fontes que o Finder encontra vêm de terceiros, e o Finder não confere quem tem direito sobre cada uma.',
    'Você responde pelo que assiste: reproduza só o que você tem direito de assistir.',
    'Ao aceitar, você declara isso para esta e as próximas reproduções.',
  ],
} as const
