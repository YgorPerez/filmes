import { readFinderQr } from './finder-qr.ts'
import { readInvitation } from './invitation.ts'
import type { QrPath } from './site-pages.ts'

// Ler QR in Você (#3038): what the phone does with what Google's scanner
// read. The phone's own camera leads to the same places, by the verified
// links of app.config.ts or by the browser.

/** Where a Finder QR leads. */
export type ScannedPlace =
  /** The TV sign-in and an approval: she confirms them on the site. */
  | { opens: 'site'; path: QrPath }
  /** The Link da Sessão, on the app's own screen. */
  | { opens: 'session'; path: string }
  /** Conectar celular: the phone becomes the TV's remote. */
  | { opens: 'control'; code: string }

/** Where the QR's text leads; null for one that is not Finder's. */
export function scannedPlace(
  text: string,
  origin: string,
): ScannedPlace | null {
  const qr = readFinderQr(text, origin)
  if (qr?.kind === 'control') return { opens: 'control', code: qr.code }
  if (qr?.kind === 'tv' || qr?.kind === 'admin')
    return { opens: 'site', path: qr.path as QrPath }
  // The Link da Sessão may also name its Presente, which `readFinderQr`
  // does not read.
  const path = text.startsWith(origin + '/participar?')
    ? readInvitation(text, origin)
    : null
  return path ? { opens: 'session', path } : null
}

/** How the reading ended (`QrScanner.kt`): `loading` while Play services
 * still fetch the scanner, `unavailable` on a phone without them. */
type Reading =
  | { status: 'read'; text: string }
  | { status: 'canceled' | 'loading' | 'unavailable' }

const CAMERA =
  'Abra a câmera do celular e aponte para o QR: o link leva ao mesmo lugar.'
const NOTICES = {
  loading: {
    title: 'O leitor ainda está chegando',
    text:
      'O Google está baixando o leitor de QR. Tente de novo daqui a pouco. ' +
      CAMERA,
  },
  unavailable: {
    title: 'O leitor de QR não abre neste celular',
    text: 'Ele depende do Google Play Services. ' + CAMERA,
  },
  refused: {
    title: 'Este QR não é do Finder',
    text: 'Leia o QR que o Finder mostra na TV ou no site.',
  },
}

/** The place the scanner's answer leads to, or what to tell her; neither
 * when she closed the scanner. */
export function scanOutcome(
  answer: string,
  origin: string,
): { place?: ScannedPlace; notice?: { title: string; text: string } } {
  const reading = JSON.parse(answer) as Reading
  if (reading.status === 'canceled') return {}
  if (reading.status !== 'read') return { notice: NOTICES[reading.status] }
  const place = scannedPlace(reading.text, origin)
  return place ? { place } : { notice: NOTICES.refused }
}
