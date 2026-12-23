// The addresses of Finder's QRs (#3034), made and read in one place, so the
// TV, the site and the phone's scanner agree. Pure: the caller gives the
// site's origin, which a fixture build changes.
import { TV_CODE } from './tv-code.ts'

/** What a Finder QR says. */
export type FinderQr =
  /** Pareamento da TV: the code the site's `/tv` confirms. */
  | { kind: 'tv'; code: string }
  /** Conectar celular: the one-use code that makes the phone a remote. */
  | { kind: 'control'; code: string }
  /** The approval of an administration a device asked for: the Casa's
   * (`ADM-`), or the Conta's (`EU-`), which names its Pessoa. */
  | {
      kind: 'admin'
      household: string
      device: string
      code: string
      person?: string
    }
  /** The Link da Sessão, with no Presente chosen. */
  | { kind: 'session'; session: string; key: string }

// Every address is matched whole, as Finder writes it: a parameter more, in
// another order or percent-encoded is not one of ours.
const addresses: [FinderQr['kind'], RegExp][] = [
  ['tv', new RegExp(`^/tv\\?codigo=(?<code>${TV_CODE})$`, 'u')],
  ['control', new RegExp(`^/controle\\?codigo=(?<code>${TV_CODE})$`, 'u')],
  [
    'admin',
    /^\/casas\/(?<household>[a-z0-9-]+)\?aparelho=(?<device>[0-9a-f]{16})&aprovar=(?<code>ADM-[0-9A-F]{10})#tvs$/u,
  ],
  [
    'admin',
    /^\/casas\/(?<household>[a-z0-9-]+)\?aparelho=(?<device>[0-9a-f]{16})&aprovar=(?<code>EU-[0-9A-F]{10})&perfil=(?<person>[a-z0-9-]+)#tvs$/u,
  ],
  [
    'session',
    /^\/participar\?sessao=(?<session>[-.\w]{1,120})&chave=(?<key>[-\w]{43})$/u,
  ],
]

/** What the QR says, with its path on the site; null for a QR of another
 * site, or an address Finder does not put in one. */
export function readFinderQr(
  text: string,
  origin: string,
): (FinderQr & { path: string }) | null {
  if (!text.startsWith(origin + '/')) return null
  const path = text.slice(origin.length)
  for (const [kind, address] of addresses) {
    const fields = address.exec(path)?.groups
    if (fields) return { kind, ...fields, path } as FinderQr & { path: string }
  }
  return null
}

function pathOf(qr: FinderQr) {
  switch (qr.kind) {
    case 'tv':
      return '/tv?codigo=' + qr.code
    case 'control':
      return '/controle?codigo=' + qr.code
    case 'admin':
      return (
        `/casas/${qr.household}?aparelho=${qr.device}&aprovar=${qr.code}` +
        (qr.person === undefined ? '' : '&perfil=' + qr.person) +
        '#tvs'
      )
    case 'session':
      return `/participar?sessao=${qr.session}&chave=${qr.key}`
  }
}

/** The address a QR carries. Throws rather than make one Finder would refuse
 * to read; the error does not repeat the address, which holds a code. */
export function finderQrUrl(qr: FinderQr, origin: string): string {
  const url = origin + pathOf(qr)
  if (readFinderQr(url, origin)?.kind !== qr.kind)
    throw new Error('Invalid Finder QR: ' + qr.kind)
  return url
}
