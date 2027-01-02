import type { FilmPlayerProps } from '@filmes/finder/web-player'
import { clockText } from '@filmes/finder/live'
import {
  POSITION_FAILURE,
  RECOVERY_LABELS,
  type RecoveryAction,
} from '@filmes/finder/playback-recovery'
import {
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type MouseEvent,
} from 'react'
import { AUDIO_PROFILE_PATH, signInPath } from '#/content/paths'
import { FinderLink } from './continue-in-app'
import { AppLink, Button } from './ds/button'
import { buttonClass } from './ds/button-class'
import { Icon } from './ds/icons'
import {
  appOf,
  hasOptions,
  playersOf,
  type Failure,
  type Player,
} from './failure-ways'
import { onlyMotor, type MotorInstall } from './motor-install'
import { MotorWay } from './motor-offer'
import { focusPlayer, frameClass, revealFailure, tap } from './player-frame'
import { SearchDetails } from './player-details'
import { useWholePlayer } from './player-panel-shape'
import { leaveWhole } from './player-whole'

// A play that ended without a film keeps the player's place (#3777): the title's wide picture, what failed and the way on
// are where she was looking, in the page or over the whole screen. The lists stay in the page, under
// it (failure-options.tsx).

/** The focus stays in the player while what is drawn in it changes. */
const holdFocus = (from: Element) =>
  focusPlayer(from.closest<HTMLElement>('[data-whole]'))

type Pressed = MouseEvent<HTMLButtonElement>
/** A press that starts the search again, in the same picture. */
const going = (act: () => unknown) => (event: Pressed) => {
  holdFocus(event.currentTarget)
  void act()
}

/** What the app does, with the place it keeps. */
const appWayOut = ({ resume }: Failure) =>
  resume?.position
    ? `O app do Finder continua de ${clockText(resume.position)}.`
    : 'O app do Finder toca este título.'

/** What failed, with the episode's code when an episode failed (#2121). */
function FailureMessage({
  failure,
  episode,
  quiet = false,
  className = 'text-body-m',
}: {
  failure: Failure
  episode?: string
  /** Another line is the one that says it now. */
  quiet?: boolean
  className?: string
}) {
  const { message } = failure
  if (!message) return null
  // Beside another player, what the app would do is said too.
  const app = playersOf(failure).length > 0 && appOf(failure)
  return (
    <p role={quiet ? undefined : 'alert'} className={className}>
      {episode && <strong>{episode} · </strong>}
      {message}
      {app && ' ' + appWayOut(failure)}
    </p>
  )
}

/** The app first, unless only the Motor plays the title here. */
function AppWay({ failure }: { failure: Failure }) {
  const app = appOf(failure)
  if (!app) return null
  return (
    <FinderLink
      href={app.href}
      label={failure.continueInApp ? 'Continuar no app' : app.label}
      continueInApp={failure.continueInApp}
      className={buttonClass({
        variant: onlyMotor(failure) ? 'secondary' : 'primary',
      })}
    />
  )
}

/** The next steps that leave the player: the profile's settings, a refused
 * account, fixed in the Casa (#2092), and a browser that left the account,
 * which signs in again, back on this page (#2171). */
function PageWays({
  failure,
  household,
}: {
  failure: Failure
  household: string
}) {
  const offered = new Set(failure.actions)
  const links: [RecoveryAction, string][] = [
    ['settings', AUDIO_PROFILE_PATH],
    ['casa', '/casas/' + encodeURIComponent(household)],
    [
      'signin',
      signInPath(
        typeof window === 'undefined' ? '/' : window.location.pathname,
      ),
    ],
  ]
  return links
    .filter(([action]) => offered.has(action))
    .map(([action, href]) => (
      <AppLink
        key={action}
        href={href}
        className={buttonClass({
          variant:
            action === 'settings' && !failure.languages
              ? 'primary'
              : 'secondary',
        })}
      >
        {RECOVERY_LABELS[action]}
      </AppLink>
    ))
}

/** The source was found, but not where she stopped (#2092): she reads it
 * again or starts over, and the saved position stays either way. */
function PositionWays({ settle }: Player) {
  return (
    <>
      <Button onClick={going(() => settle(false))}>
        {POSITION_FAILURE.retry}
      </Button>
      <Button variant="secondary" onClick={going(() => settle(true))}>
        {POSITION_FAILURE.start}
      </Button>
    </>
  )
}

/** Whether a second try would fail the same. */
const wouldFailAgain = ({
  languages,
  terms,
  discoverAgain,
  actions,
}: Failure) => languages || terms || (!discoverAgain && actions?.length === 0)

/** Looks again, unless a second try would fail the same. */
function Retry({ player, failure }: { player: Player; failure: Failure }) {
  if (failure.offerAutomatic)
    return (
      <Button
        disabled={player.pending}
        onClick={going(() => player.chooseQuality())}
      >
        Usar qualidade automática
      </Button>
    )
  if (wouldFailAgain(failure)) return null
  const { discoverAgain, actions } = failure
  const second = actions?.includes('settings') || appOf(failure) || failure.last
  return (
    <Button
      variant={second ? 'secondary' : undefined}
      disabled={player.pending}
      onClick={going(() => player.play(0))}
    >
      {discoverAgain ? 'Buscar novas fontes' : RECOVERY_LABELS.retry}
    </Button>
  )
}

type PlayingFailed = Pick<
  FailedProps,
  'player' | 'failure' | 'household' | 'episode'
>

/** What failed while the film goes on: over it first (`RefusedOverFilm`), then
 * in the page under it, where it is not told again. */
export function PlayingFailure({
  player,
  failure,
  household,
  episode,
  over = false,
}: PlayingFailed & { over?: boolean }) {
  return (
    <>
      <FailureMessage
        failure={failure}
        episode={episode}
        quiet={!over}
        className={over ? '' : undefined}
      />
      <div
        className={
          'flex flex-wrap items-center gap-2 empty:hidden' +
          (over ? ' mt-2 justify-center' : '')
        }
      >
        <AppWay failure={failure} />
        <PageWays failure={failure} household={household} />
        {(failure.offerAutomatic || failure.actions?.includes('settings')) && (
          <Retry player={player} failure={failure} />
        )}
      </div>
    </>
  )
}

/** Long enough to read it and to press its way on. */
const REFUSED_MS = 8000

/** The same over the picture, which full screen shows too, for a few seconds,
 * and while the focus is in it. */
export function RefusedOverFilm({
  gone,
  ...failed
}: PlayingFailed & { gone: (failure: Failure) => void }) {
  const box = useRef<HTMLDivElement>(null)
  const leave = useEffectEvent(() => {
    if (!box.current?.contains(document.activeElement)) gone(failed.failure)
  })
  useEffect(() => {
    const timer = setInterval(() => leave(), REFUSED_MS)
    return () => clearInterval(timer)
  }, [])
  return (
    <div ref={box}>
      <PlayingFailure {...failed} over />
    </div>
  )
}

type FailedProps = Pick<
  FilmPlayerProps,
  'details' | 'household' | 'advance'
> & {
  player: Player
  failure: Failure
  episode?: string
  /** The Motor she went to install (#4919). */
  install: MotorInstall
  /** Brings what is under it in the page into view. */
  showOptions: () => void
  close: () => void
}

/** Another language than hers plays only once she says so (#3940). */
function LanguageWays({
  player,
  failure,
}: {
  player: Player
  failure: Failure
}) {
  return failure.languages?.map(({ code, label }, i) => (
    <Button
      key={label}
      variant={i || appOf(failure) ? 'secondary' : undefined}
      disabled={player.pending}
      onClick={going(() => player.acceptLanguage(code))}
    >
      {label}
    </Button>
  ))
}

/** The last Episódio that aired, in the place of one that has not (#4920). */
function LastAiredWay({
  failure: { last },
  advance,
}: Pick<FailedProps, 'failure' | 'advance'>) {
  if (!last || !advance) return null
  return (
    <Button onClick={going(() => advance(last.episode))}>{last.label}</Button>
  )
}

function Ways({
  player,
  failure,
  household,
  install,
  showOptions,
  advance,
}: FailedProps) {
  const whole = useWholePlayer()
  if (failure.position) return <PositionWays {...player} />
  const pages = <PageWays failure={failure} household={household} />
  // Her settings are what may change the answer.
  const first = failure.actions?.includes('settings') && !failure.languages
  return (
    <>
      <MotorWay
        failure={failure}
        install={install}
        // How the install goes is said in the page.
        onPress={({ currentTarget }) => {
          if (whole) void leaveWhole(currentTarget).then(showOptions)
        }}
      />
      <AppWay failure={failure} />
      <LanguageWays player={player} failure={failure} />
      <LastAiredWay failure={failure} advance={advance} />
      {first && pages}
      <Retry player={player} failure={failure} />
      {!first && pages}
      {whole && hasOptions(player, failure) && (
        <Button
          variant="secondary"
          onClick={({ currentTarget }) =>
            void leaveWhole(currentTarget).then(showOptions)
          }
        >
          Mais opções
        </Button>
      )}
    </>
  )
}

/** The title's picture behind the failure; none when it does not load. */
function Backdrop({ url }: { url?: string | null }) {
  const [broken, setBroken] = useState<string>()
  if (!url || url === broken) return null
  return (
    <img
      src={url}
      onError={() => setBroken(url)}
      alt=""
      className="absolute inset-0 size-full object-cover opacity-30"
    />
  )
}

/** The player's frame once the play ended without a film. */
export function FailedPlayer(props: FailedProps) {
  const { player, failure, details, episode, close } = props
  const frame = useRef<HTMLDivElement>(null)
  const whole = useWholePlayer()
  useEffect(() => {
    // It was on a button that left with the loading screen or the film.
    if (document.activeElement === document.body) holdFocus(frame.current!)
    revealFailure(frame.current!)
  }, [])
  return (
    <div ref={frame} data-player data-theme="dark" className={frameClass}>
      <Backdrop url={details?.backdrop} />
      {whole && (
        <button
          type="button"
          aria-label="Voltar"
          onClick={({ currentTarget }) => {
            // The arrow goes with the full screen.
            holdFocus(currentTarget)
            void leaveWhole(currentTarget)
          }}
          className={tap + ' absolute top-1 left-1 z-10 size-11'}
        >
          <Icon name="back" />
        </button>
      )}
      <div className="absolute inset-0 overflow-auto">
        <div className="flex min-h-full flex-col items-start justify-center gap-2 p-3 @lg:px-5">
          <FailureMessage
            failure={failure}
            episode={episode}
            quiet={player.torrents?.chosen !== undefined && !failure.position}
            // Clear of the one button in a corner; a phone's picture has room
            // for three lines over two rows of buttons.
            className={
              (whole ? 'pl-10' : 'pr-10') + ' text-caption @lg:text-body-m'
            }
          />
          <div className="flex flex-wrap items-center gap-2">
            <Ways {...props} />
          </div>
          <SearchDetails reasons={player.searchReasons()} />
        </div>
      </div>
      {!whole && (
        <button
          type="button"
          aria-label="Fechar o player"
          onClick={close}
          className={tap + ' absolute top-1 right-1 size-11'}
        >
          <Icon name="close" size={22} />
        </button>
      )}
    </div>
  )
}
