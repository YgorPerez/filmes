import { Linking } from 'react-native'
import { account, device } from './app-device'
import { ask } from './question'
import { scanOutcome } from './scan-qr'
import { toast } from './toast'
import { goesOut } from './update-restart'

/** Ler QR (#3038): the scanner, then the page the QR leads to. The
 * site opens in the browser, signed in as her when this phone has her
 * Conta and is in her own profile; the other two open in the app. */
export async function readQr(ways: {
  /** Whose profile is open. */
  person: string
  session: (path: string) => void
  household: (link: string) => void
  control: (code: string) => void
}) {
  goesOut()
  const { place, question } = scanOutcome(
    await device.scanQr(),
    device.origin,
    () => {
      void Linking.openSettings()
    },
  )
  if (question) return ask(question)
  if (place?.opens === 'session') return ways.session(place.path)
  if (place?.opens === 'household') return ways.household(place.link)
  if (place?.opens === 'control') return ways.control(place.code)
  if (place)
    await account
      .openSite(place.path, ways.person)
      .catch(() => toast('Não foi possível abrir o navegador.'))
}
