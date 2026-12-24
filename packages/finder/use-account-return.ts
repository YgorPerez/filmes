// "Continuar com a minha Conta" (#3198): out to her browser, and back signed in.
import { useEffect, useEffectEvent, useRef } from 'react'
import { account } from './app-device'
import { type Screen } from './app-screens'
import { listenReturns } from './incoming-link'
import { toast } from './toast'

const NOT_BACK =
  'Não deu para entrar pelo navegador. Tente de novo ou use um código.'

/** She confirmed, and left the Casa or lost it before the return (#3199). */
const UNPAIRED =
  'Você entrou na sua Conta. Não deu para conectar este celular à Casa.'

type Show = (next: Screen | ((current: Screen) => Screen)) => void

/** Hears the return and gives the login's button, which is the only thing
 * that opens the browser: the app never does it by itself. */
export function useAccountReturn({
  screen,
  setScreen,
  interrupt,
  accountChanged,
}: {
  screen: Screen
  setScreen: Show
  interrupt: () => void
  accountChanged: () => void
}) {
  const cameBack = useEffectEvent(async (link: string) => {
    const status = await account.comeBack(link).catch(() => 'failed' as const)
    // A link this phone did not ask for, or one it already used.
    if (status === 'none') return
    if (status === 'unpaired') toast(UNPAIRED)
    if (status === 'done' || status === 'unpaired') return accountChanged()
    // In a Casa the launch goes on: there is no login under it.
    const { alone } = await account.access().catch(() => ({ alone: false }))
    if (!alone && screen.kind !== 'you') return toast(NOT_BACK)
    interrupt()
    setScreen((current) =>
      current.kind === 'you'
        ? { ...current, notice: NOT_BACK }
        : {
            kind: 'you',
            back: current.kind === 'start' ? { kind: 'login' } : current,
            notice: NOT_BACK,
          },
    )
  })
  useEffect(() => listenReturns((link) => void cameBack(link)), [])
  async function ask(back: Screen) {
    if (await account.signedIn()) return setScreen({ kind: 'you', back })
    await account.askBrowser()
    setScreen({ kind: 'you', back, waiting: true })
  }
  // A second tap while the browser opens would ask it twice.
  const asking = useRef(false)
  return async (back: Screen) => {
    if (asking.current) return
    asking.current = true
    await ask(back).catch(() =>
      toast('Não foi possível abrir o navegador. Confira sua conexão.'),
    )
    asking.current = false
  }
}
