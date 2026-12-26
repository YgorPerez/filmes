// The menu of the face (#3674, spec #3671) in words: her face, always in
// sight, opens the faces of the Casa, and a tap on one changes profile. A
// narrow file: the shell every page loads imports it.

import { listed } from './words.ts'

export const PROFILE_MENU = {
  /** What the face says it is, and whose profile is open. */
  label: (names: readonly string[]) =>
    names.length ? `Menu do perfil: ${listed(names)}` : 'Menu do perfil',
  title: 'Trocar perfil',
  /** After the name of a profile in use. */
  inUse: 'em uso',
  hasPin: 'PIN',
  group: 'Assistir em grupo',
  /** Alone in the Casa. */
  invite: 'Adicionar alguém à Casa',
  pin: (name: string) => `PIN de ${name}`,
  open: 'Abrir perfil',
  back: 'Voltar',
  /** Why a profile did not open. */
  errors: {
    pin: 'Confira o PIN e tente de novo.',
    limite: 'Muitas tentativas. Tente de novo em um minuto.',
    falha: 'Não deu para trocar de perfil agora. Tente de novo.',
  },
} as const

export type ProfileChangeError = keyof typeof PROFILE_MENU.errors

/** What a change answers: where the profile it opened starts, or why it did
 * not open. */
export type ProfileChange = { href: string } | { error: ProfileChangeError }
