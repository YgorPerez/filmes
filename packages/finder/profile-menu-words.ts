// What the menu of the face says besides `profile-menu.ts` (#3674, spec #3671): the PIN typed in it or on its own page,
// and why a profile did not open. A narrow file: the shell every page loads imports it.

/** Why a PIN did not open a profile. Apart from the rest: the page of a TV
 * carries only these. */
export const PIN_WRONG = 'Confira o PIN e tente de novo.'
/** The same, when the device cannot say which it was. */
export const PIN_UNSURE =
  'Confira o PIN. Depois de muitas tentativas, é preciso esperar um pouco.'

export const PROFILE_MENU = {
  /** After the name of a profile in use. */
  inUse: 'em uso',
  hasPin: 'PIN',
  pin: (name: string) => `PIN de ${name}`,
  open: 'Desbloquear',
  /** While the server checks it, for the screen reader. */
  opening: 'Desbloqueando…',
  back: 'Cancelar',
  /** Of who signed in, with her Google (#3678). */
  forgot: 'Esqueci o PIN',
  /** After a PIN that did not open her: the full picker, which reads the
   * profiles again. Hers may be gone, or she may have left the Casa. */
  everyone: 'Ver todos os perfis',
  /** While the faces are read, for the screen reader. */
  reading: 'Lendo os perfis…',
  unread: 'Não deu para ler os perfis agora.',
  again: 'Tentar de novo',
  /** Why a profile did not open. */
  errors: {
    pin: PIN_WRONG,
    /** With no wait told: `pin-wait.ts` says how long (#3675). */
    limite: 'Muitas tentativas. Tente de novo em um minuto.',
    falha: 'Não deu para trocar de perfil agora. Tente de novo.',
  },
} as const

export type ProfileChangeError = keyof typeof PROFILE_MENU.errors

/** What a change answers: where the profile it opened starts, or why it did
 * not open. */
export type ProfileChange = { href: string } | ProfileRefusal

/** `wait`: the seconds until another PIN is taken (#3675). */
export type ProfileRefusal = {
  error: ProfileChangeError
  wait?: number | undefined
}
