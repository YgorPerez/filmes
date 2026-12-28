import {
  awaitMotor,
  declineMotor,
  motorInstallers,
  offersMotor,
  rememberLocalService,
  type Installer,
} from '@filmes/finder/local-service'
import { browserStorage } from '@filmes/finder/settings'
import {
  useEffect,
  useEffectEvent,
  useId,
  useState,
  type MouseEvent,
  type ReactNode,
} from 'react'
import { PRIVACY_PATH } from '#/content/terms'
import { AppLink, Button } from './ds/button'
import { buttonClass } from './ds/button-class'
import { Panel } from './ds/panel'
import type { Failure, Player } from './failure-ways'

// The Motor do filmes on a computer without it (#4919): under the player of the first title, until she says no or it is
// here, and in the open once a title only plays with it. The page then looks for the one she went to install.

/** Only the Motor plays the title here: it leads, before the app. */
export const onlyMotor = ({ code, installers = [] }: Failure) =>
  code === 'torrent_only' && installers.length > 0

/** `late` is still looking. */
type Stage = 'idle' | 'waiting' | 'late' | 'here'

export type MotorInstall = {
  stage: Stage
  begin: () => void
  /** A TV has the title: the Motor starts nothing here. */
  onTv?: boolean
}

/** Looks for the Motor from the download on. Once it answers, a title that
 * `ended` for want of it starts, from where it was, unless it is `onTv`. */
export function useMotorInstall(
  { play }: Pick<Player, 'play'>,
  ended: Failure | undefined,
  onTv = false,
): MotorInstall {
  const [stage, setStage] = useState<Stage>('idle')
  const [downloads, setDownloads] = useState(0)
  const waits = !onTv && ended?.installers?.length ? ended : undefined
  // A file the browser did not open needs its ffmpeg, which an old one lacks.
  const takes = useEffectEvent(
    ({ remux }: { remux: boolean }) => remux || !waits || onlyMotor(waits),
  )
  const start = useEffectEvent(() => {
    if (waits) void play(0)
  })
  useEffect(() => {
    if (!downloads) return
    return awaitMotor({
      takes: (service) => takes(service),
      arrived: (service) => {
        rememberLocalService(browserStorage(), service)
        setStage('here')
        start()
      },
      late: () => setStage('late'),
    })
  }, [downloads])
  return {
    stage,
    onTv,
    begin: () => {
      setStage('waiting')
      setDownloads((n) => n + 1)
    },
  }
}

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
