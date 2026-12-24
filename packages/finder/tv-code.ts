/** The code of a TV, for pairing it (`/tv`) or for its Conectar celular
 * (`/controle`): eight letters, with no I and no O. */
export const TV_CODE = '[A-HJ-NP-Z]{8}'

const whole = new RegExp(`^${TV_CODE}$`)

export const isTvCode = (code: string) => whole.test(code)
