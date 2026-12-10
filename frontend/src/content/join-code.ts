import { within } from './form-fields'

// "Tenho um código" on `/participar` (#646): the Session's six characters,
// typed on a TV browser or a borrowed phone instead of the long link,
// post to `/participar/codigo`, which sends her to the link. Shared by the
// page and the server, so nothing here imports the engine.

export const JOIN_CODE_ACTION = '/participar/codigo'

/** The page with the field, for a guest who came by the site instead of
 * the link: `/entrar` and the logged-out 404 lead there (#1037). */
export const JOIN_PATH = '/participar'

/** Why the code did not open a Session, on `/participar` (`codigo`): a
 * told Session, none with it, or too many wrong codes in a minute. */
const JOIN_CODE_REFUSALS = ['contada', 'inexistente', 'espera'] as const
export type JoinCodeRefusal = (typeof JOIN_CODE_REFUSALS)[number]

const isJoinCodeRefusal = within(JOIN_CODE_REFUSALS)

/** The longest wait, in seconds: a minute (#646). */
const MAX_WAIT = 60

/** The seconds of a wait in the address, from 1 to a minute. */
const waitSeconds = (value: unknown): number | undefined => {
  const n = Number(value)
  return Number.isInteger(n) && n >= 1 && n <= MAX_WAIT ? n : undefined
}

/** The refusal `/participar` shows under the field, if any, and with
 * `espera` how many seconds the field stays off (`segundos`, #1425). */
export const joinCodeSearch = (search: Record<string, unknown>) => {
  const codigo = isJoinCodeRefusal(search.codigo) ? search.codigo : undefined
  return {
    codigo,
    segundos: codigo === 'espera' ? waitSeconds(search.segundos) : undefined,
  }
}

/** Back to the field, saying why; a wait says how long. */
export const joinCodeRefusedPath = (
  refusal: JoinCodeRefusal,
  seconds?: number,
): string =>
  `${JOIN_PATH}?codigo=${refusal}${seconds === undefined ? '' : `&segundos=${seconds}`}`
