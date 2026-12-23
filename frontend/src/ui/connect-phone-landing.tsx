import { buttonClass } from './ds/button-class'
import { OutsideShell } from './outside-shell'

/** The page under the QR of "Conectar celular": the way into the app. */
export function ConnectPhoneLanding({ code }: { code: string | undefined }) {
  return (
    <OutsideShell>
      <main className="mx-auto flex w-full max-w-[464px] flex-col items-start gap-4 px-4 py-8">
        <h1 className="text-display text-balance font-stretch-condensed">
          Conectar o celular à TV
        </h1>
        {code === undefined ? (
          <p>
            Este código não vale. Na TV, abra o menu, escolha Conectar celular e
            leia o QR de novo.
          </p>
        ) : (
          <>
            <p>
              O celular controla a TV pelo app Finder, com a mesma Casa da TV.
              Abra o app para conectar.
            </p>
            <a
              href={'finder://controle?codigo=' + code}
              className={buttonClass()}
            >
              Abrir no Finder
            </a>
            <p className="text-fg-2">
              O código vale por poucos minutos e conecta um celular só.
            </p>
          </>
        )}
      </main>
    </OutsideShell>
  )
}
