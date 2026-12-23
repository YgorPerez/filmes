import { account, device } from './app-device'
import { ask } from './question'
import { scanOutcome } from './scan-qr'
import { toast } from './toast'

/** Ler QR (#3038): Google's scanner, then the page the QR leads to. The
 * site opens in the browser, signed in as her when this phone has her
 * Conta; the other two open in the app. */
export async function readQr(ways: {
  session: (path: string) => void
  control: (code: string) => void
}) {
  const { place, notice } = scanOutcome(await device.scanQr(), device.origin)
  if (notice) return ask({ ...notice, cancel: 'Entendi', answers: [] })
  if (place?.opens === 'session') return ways.session(place.path)
  if (place?.opens === 'control') return ways.control(place.code)
  if (place)
    await account
      .openSite(place.path)
      .catch(() => toast('Não foi possível abrir o navegador.'))
}
