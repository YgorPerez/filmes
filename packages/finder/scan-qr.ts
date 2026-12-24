import { HOUSEHOLD_LINK_PATH } from './app-links.ts'
import { readFinderQr } from './finder-qr.ts'
import { readInvitation } from './invitation.ts'
import type { Question } from './question.ts'
import type { QrPath } from './site-pages.ts'

// Ler QR in Você (#3038): what the phone does with what its scanner
// read. The phone's own camera leads to the same places, by the verified
// links of app.config.ts or by the browser.

/** Where a Finder QR leads. */
export type ScannedPlace =
  /** The TV sign-in and an approval: she confirms them on the site. */
  | { opens: 'site'; path: QrPath }
  /** The Link da Sessão, on the app's own screen. */
  | { opens: 'session'; path: string }
  /** The Link da Casa, on the app's own screen (#3206). */
  | { opens: 'household'; link: string }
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
  if (text.startsWith(`${origin}${HOUSEHOLD_LINK_PATH}#`))
    return { opens: 'household', link: text }
  // The Link da Sessão may also name its Presente, which `readFinderQr`
  // does not read.
  const path = text.startsWith(origin + '/participar?')
    ? readInvitation(text, origin)
    : null
  return path ? { opens: 'session', path } : null
}

/** How the reading ended (`QrScanner.kt`). She refused the camera: `denied`
 * when Android asks again, `blocked` when only the app's settings allow it.
 * `unavailable`: there is no camera, or it did not open. */
type Reading =
  | { status: 'read'; text: string }
  | { status: 'canceled' | 'denied' | 'blocked' | 'unavailable' }

const REFUSED = 'O Finder não pode usar a câmera'
const PHONE_CAMERA =
  'abra a câmera do celular e aponte para o QR: o link leva ao mesmo lugar.'
const NOTICES = {
  denied: {
    title: REFUSED,
    text: `Toque em Ler QR de novo para permitir. Ou ${PHONE_CAMERA}`,
  },
  blocked: {
    title: REFUSED,
    text: `Permita a câmera nos ajustes do app. Ou ${PHONE_CAMERA}`,
  },
  unavailable: {
    title: 'A câmera não abriu no Finder',
    text: `Para ler o QR, ${PHONE_CAMERA}`,
  },
  other: {
    title: 'Este QR não é do Finder',
    text: 'Leia o QR que o Finder mostra na TV ou no site.',
  },
}

/** The place the scanner's answer leads to, or what to tell her; neither
 * when she closed the scanner. `openSettings` opens the app's settings. */
export function scanOutcome(
  answer: string,
  origin: string,
  openSettings: () => void,
): { place?: ScannedPlace; question?: Question } {
  const reading = JSON.parse(answer) as Reading
  if (reading.status === 'canceled') return {}
  const place =
    reading.status === 'read' ? scannedPlace(reading.text, origin) : null
  if (place) return { place }
  const said = reading.status === 'read' ? 'other' : reading.status
  return {
    question: {
      ...NOTICES[said],
      cancel: 'Entendi',
      answers:
        said === 'blocked'
          ? [{ text: 'Abrir os ajustes', onPress: openSettings }]
          : [],
    },
  }
}
