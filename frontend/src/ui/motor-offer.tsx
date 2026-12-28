import {
  declineMotor,
  motorInstallers,
  offersMotor,
  type Installer,
} from '@filmes/finder/local-service'
import { browserStorage } from '@filmes/finder/settings'
import { useId, useState, type MouseEvent, type ReactNode } from 'react'
import { PRIVACY_PATH } from '#/content/terms'
import { AppLink, Button } from './ds/button'
import { buttonClass } from './ds/button-class'
import { Panel } from './ds/panel'
import type { Failure } from './failure-ways'
import { onlyMotor, type MotorInstall, type Stage } from './motor-install'

// The Motor do filmes on a computer without it (#4919): under the player of the first title, until she says no or it is
// here, and in the open once a title only plays with it. The page then looks for the one she went to install.

/** The Motor as the main way out, in the failure's picture. */
export function MotorWay({
  failure,
  install,
  onPress,
}: {
  failure: Failure
  install: MotorInstall
  onPress?: (event: MouseEvent<HTMLElement>) => void
}) {
  const own = failure.installers?.[0]
  if (!own || !onlyMotor(failure)) return null
  return (
    <AppLink
      href={own.href}
      className={buttonClass()}
      onClick={(event) => {
        install.begin()
        onPress?.(event)
      }}
    >
      Instalar o Motor do filmes
    </AppLink>
  )
}

/** What the page does while she installs it, and what to check when it does
 * not appear. The line is there from the start, so a screen reader hears it
 * change. */
function InstallStage({
  stage,
  starts,
}: {
  stage: Stage
  /** The title waits for it. */
  starts: boolean
}) {
  const then = starts
    ? 'Quando o Motor abrir, este título começa sozinho.'
    : 'A página avisa quando o Motor abrir.'
  return (
    <div role="status" className="text-body-m empty:hidden">
      {stage === 'waiting' && (
        <p>
          Abra o arquivo baixado para instalar. Se o navegador perguntar,
          permita o acesso aos apps deste aparelho. {then}
        </p>
      )}
      {stage === 'late' && (
        <>
          <p>O Motor do filmes ainda não respondeu. Confira se:</p>
          <ul className="list-disc py-1 pl-5">
            <li>
              a instalação terminou e o Motor está aberto, com o ícone ao lado
              do relógio (no Linux, extraia o arquivo e abra o filmes-motor);
            </li>
            <li>
              este site tem permissão, no navegador, para acessar os apps deste
              aparelho.
            </li>
          </ul>
          <p>A página continua procurando. {then}</p>
        </>
      )}
      {stage === 'here' && !starts && (
        <p>O Motor do filmes está pronto neste computador.</p>
      )}
    </div>
  )
}

/** What it does, its downloads and how the install goes. */
export function MotorCard({
  installers,
  install,
  starts = false,
  children,
}: {
  installers: readonly Installer[]
  install: MotorInstall
  starts?: boolean
  /** Beside the downloads. */
  children?: ReactNode
}) {
  const id = useId()
  if (installers.length === 0) return null
  return (
    <div className="w-full">
      <Panel
        id={id}
        title="Motor do filmes"
        lead="Um programa grátis para este computador. Com ele, o site toca aqui também os títulos que o navegador não abre sozinho."
      >
        <p className="text-caption text-fg-2">
          Parte deles vem por torrent: o computador troca pedaços do arquivo com
          outras pessoas, e elas veem o endereço IP dele e qual arquivo ele
          pede.{' '}
          <AppLink href={PRIVACY_PATH} className="underline">
            Ver a política de privacidade
          </AppLink>
        </p>
        <InstallStage stage={install.stage} starts={starts} />
        {(starts || install.stage !== 'here') && (
          <div className="flex flex-wrap items-center gap-2">
            {installers.map(({ label, href }, i) => (
              <AppLink
                key={label}
                href={href}
                className={buttonClass({ variant: i ? 'quiet' : 'secondary' })}
                onClick={install.begin}
              >
                {label}
              </AppLink>
            ))}
            {children}
          </div>
        )}
      </Panel>
    </div>
  )
}

/** Under the first title she opens to watch, which plays all the same. */
export function FirstMotorOffer({
  install,
  declined,
}: {
  install: MotorInstall
  /** It left with the focus. */
  declined: () => void
}) {
  const [closed, setClosed] = useState(false)
  if (closed || (install.stage === 'idle' && !offersMotor(browserStorage())))
    return null
  return (
    <MotorCard installers={motorInstallers()} install={install}>
      <Button
        variant="quiet"
        onClick={() => {
          declineMotor(browserStorage())
          setClosed(true)
          declined()
        }}
      >
        Agora não
      </Button>
    </MotorCard>
  )
}
