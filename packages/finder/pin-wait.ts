// The wait after many wrong PINs on a profile (#3675), as the site and the
// app say it.
import { PROFILE_MENU, type ProfileRefusal } from './profile-menu-words.ts'

/** The seconds in an address or in the device's answer, or nothing. */
export function waitSeconds(value: unknown): number | undefined {
  const seconds = Number(value)
  return Number.isInteger(seconds) && seconds > 0 && seconds <= 86_400
    ? seconds
    : undefined
}

const amount = (count: number, unit: string) =>
  `${count} ${unit}${count === 1 ? '' : 's'}`

/** Rounded up, so that coming back then always works. `own`: the profile is
 * known to be of who types, who may end the wait with her Conta. */
export function pinWaitWords(seconds: number, own = false): string {
  const minutes = Math.ceil(seconds / 60)
  const wait =
    minutes < 60
      ? amount(minutes, 'minuto')
      : amount(Math.ceil(minutes / 60), 'hora')
  const words = `Muitas tentativas. Tente de novo em ${wait}.`
  // A minute is over before she gets there, and it may be of her network,
  // which a new PIN does not end.
  return own && minutes > 1
    ? `${words} Para abrir antes, troque o PIN no site, com a sua Conta.`
    : words
}

/** Why a profile did not open from the face's menu, or from its own page. */
export const changeRefusal = (
  { error, wait }: ProfileRefusal,
  own?: boolean,
): string =>
  error === 'limite' && wait !== undefined
    ? pinWaitWords(wait, own)
    : PROFILE_MENU.errors[error]

/** Why a PIN did not open the profile, by what the device rejected with:
 * `pin`, it was wrong; `wait`, the seconds until another. An app from before
 * #3671, no answer and the Downloads with no connection say neither. */
export function pinRefusal(error: unknown): string {
  if (!(error instanceof Object && 'code' in error)) return PROFILE_MENU.unsure
  if (error.code === 'pin') return PROFILE_MENU.errors.pin
  const seconds =
    error.code === 'wait' && 'message' in error
      ? waitSeconds(error.message)
      : undefined
  return seconds === undefined ? PROFILE_MENU.unsure : pinWaitWords(seconds)
}
