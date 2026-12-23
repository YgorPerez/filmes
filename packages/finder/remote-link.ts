import { toast } from './toast'

/** Conectar celular on the phone (#3034): spends the code of the TV's QR as
 * `person` of `household`, and the phone becomes that TV's remote. Ler QR
 * and the phone's camera both come here (#3038); the claim itself is
 * #3035's, and until it is here the phone says so. */
export function claimRemote(_claim: {
  code: string
  household: string
  person: string
}) {
  toast('Este Finder ainda não controla a TV por QR.')
}
