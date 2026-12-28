import { useEffect, useState } from 'react'
import {
  awaitExtension,
  declineExtension,
  extensionPage,
} from '@filmes/finder/extension'
import {
  languageBackLabels,
  languageElsewhereLabels,
  languageLine,
  languageOfferLabels,
} from '@filmes/finder/playback-recovery'
import { browserStorage } from '@filmes/finder/settings'
import { languageBase } from '@filmes/finder/source-details'
import type { usePlayer } from '@filmes/finder/web-player'
import { FinderLink, PreferredInApp } from './continue-in-app'
import { InlineIcon } from './ds/icons'
import type { EmbeddedAudio } from './embedded-audio'
import { AppLink } from './outside-shell'

// What the player says of the language she wanted while another plays (#3186, spec #3166, D14): one line under the
// picture, or over it in fullscreen, which leaves by itself, and the same action in the Voz panel, which stays. A new
// file in it comes first (#2704), then where it plays besides this browser (#2765): the app, the extension, the Motor.

type PlayerControls = ReturnType<typeof usePlayer>
type Controls = Pick<
  PlayerControls,
  | 'audioChosen'
  | 'changes'
  | 'inFile'
  | 'languageElsewhere'
  | 'languageLine'
  | 'languageOffer'
  | 'preferredInApp'
  | 'vlc'
>

/** One thing to say, in the line and in Voz. */
type Said = {
  /** What it is: the line that left does not come back for the same one. */
  key: string
  /** The line, in a few words, and its button. */
  line?: string
  short?: string
  /** The same, whole, in Voz. */
  note?: string
  action?: string
  app?: PlayerControls['preferredInApp']
  press?: () => void
  /** An install, in the store's own tab when it is the extension's. */
  href?: string
  store?: boolean
  /** Ends the search that is on. */
  cancel?: () => void
  /** What closing the line does besides. */
  onClose?: () => void
}

/** The extension's ID in the store; empty until it is published (#3116). */
const EXTENSION = import.meta.env.FINDER_EXTENSION

/** Her language, in the file that plays: a track of it that opens now. */
function inThisFile(
  { inFile, audioChosen, changes }: Controls,
  embedded: EmbeddedAudio,
): Said | null | undefined {
  if (!inFile) return undefined
  const { language, track } = inFile
  const id = embedded.switching ?? embedded.playing
  const heard = embedded.tracks.find((item) => item.id === id)?.language
  if (heard && languageBase(heard) === language) return null
  if (track === undefined) return undefined
  return {
    key: 'back ' + language,
    line: languageLine(language, true),
    short: 'Trocar',
    ...languageBackLabels(language),
    press: () => {
      changes()
      void embedded.choose(track, audioChosen)
    },
  }
}

/** Her language where this browser does not play it. */
function elsewhereWay({
  languageElsewhere: elsewhere,
  preferredInApp: app,
}: Controls): Said | undefined {
  if (!elsewhere) return undefined
  const { language, converter, motor } = elsewhere
  const line = languageLine(language, false)
  // The app has no way to install it, and the Motor asks for more.
  const kind = app
    ? 'app'
    : elsewhere.extension && EXTENSION
      ? 'extension'
      : motor && 'motor'
  if (!kind) return undefined
  const labels = languageElsewhereLabels(language, kind, converter)
  const store = kind === 'extension'
  return {
    key: kind + ' ' + language,
    line,
    short: app ? 'Abrir no app' : labels.action,
    ...labels,
    app,
    store,
    href: store ? extensionPage(EXTENSION) : motor,
  }
}

function offerWay({ languageOffer: offer }: Controls): Said | undefined {
  if (!offer) return undefined
  const { language, status, accept, decline, close } = offer
  const labels: { note?: string; action?: string } =
    languageOfferLabels(language)[status]
  const ready = status === 'ready'
  return {
    key: status + ' ' + language,
    line: ready ? languageLine(language, true) : labels.note,
    short: ready ? 'Trocar' : labels.action,
    ...labels,
    press: accept,
    cancel: status === 'searching' ? decline : undefined,
    onClose: close,
  }
}

function languageWay(player: Controls, embedded: EmbeddedAudio) {
  const here = inThisFile(player, embedded)
  if (here !== undefined) return here
  const offer = offerWay(player)
  const elsewhere = elsewhereWay(player)
  return player.languageOffer?.status === 'ask'
    ? (elsewhere ?? offer ?? null)
    : (offer ?? elsewhere ?? null)
}

/** What there is to say now. The page waits for the extension even after the
 * line left. */
export function useLanguageWay(player: Controls, embedded: EmbeddedAudio) {
  const way = languageWay(player, embedded)
  const extension = way?.store && player.languageElsewhere?.extension
  const [installing, setInstalling] = useState(false)
  useEffect(() => {
    if (!installing || !extension) return
    // The extension only speaks to a page opened after it.
    return awaitExtension(extension, () => location.reload())
  }, [installing, extension])
  return way && { ...way, onInstall: () => setInstalling(true) }
}

export type LanguageWay = ReturnType<typeof useLanguageWay>

/** Below it, the picture has no room for a notice clear of the controls: the
 * container's `@lg`. */
const ROOMY_PX = 512

/** The player is small and not in fullscreen, so what it says at length goes
 * under the picture (#3004). */
function useSmallPicture(frame: HTMLElement | null) {
  const [small, setSmall] = useState(false)
  useEffect(() => {
    if (!frame) return
    const measure = () =>
      setSmall(
        frame.clientWidth < ROOMY_PX &&
          !document.fullscreenElement &&
          !frame.closest('[data-expanded]'),
      )
    const resized = new ResizeObserver(measure)
    resized.observe(frame)
    document.addEventListener('fullscreenchange', measure)
    return () => {
      resized.disconnect()
      document.removeEventListener('fullscreenchange', measure)
    }
  }, [frame])
  return small
}

/** How long the line stays, unless it has the focus or the pointer. */
const LINE_MS = 8000

export function LanguageLine({
  way,
  seen,
  under,
}: {
  way: LanguageWay
  seen: PlayerControls['languageLine']
  /** Under the picture, not over it. */
  under: boolean
}) {
  if (!way || seen.closed || seen.left === way.key) return null
  return (
    <Line
      key={way.key}
      way={way}
      leave={() => seen.leave(way.key)}
      close={() => {
        if (way.store) declineExtension(browserStorage())
        way.onClose?.()
        seen.close()
      }}
      under={under}
    />
  )
}

/** The line, over the picture or under it. It waits while something else is
 * said there. */
export function useLanguageLine(
  frame: HTMLElement | null,
  {
    waits,
    ...props
  }: Omit<Parameters<typeof LanguageLine>[0], 'under'> & { waits: boolean },
) {
  const under = useSmallPicture(frame)
  if (waits) return {}
  const line = <LanguageLine {...props} under={under} />
  return under ? { under: line } : { over: line }
}

/** Runs `leave` after `LINE_MS` with nothing holding it. */
function useLeaving(leave: () => void) {
  const [focused, focus] = useState(false)
  const [hovered, hover] = useState(false)
  const held = focused || hovered
  const [run] = useState(() => leave)
  useEffect(() => {
    if (held) return
    const timer = setTimeout(run, LINE_MS)
    return () => clearTimeout(timer)
  }, [held, run])
  return {
    onFocus: () => focus(true),
    onBlur: () => focus(false),
    onPointerEnter: () => hover(true),
    onPointerLeave: () => hover(false),
  }
}

const round =
  'rounded-full text-fg transition-colors hover:bg-fg/15 focus-visible:outline-2 focus-visible:outline-fg'
const button = round + ' grid min-h-11 shrink-0 place-items-center px-3'

function Line({
  way,
  leave,
  close,
  under,
}: {
  way: NonNullable<LanguageWay>
  leave: () => void
  close: () => void
  under: boolean
}) {
  const holds = useLeaving(leave)
  return (
    <div
      {...holds}
      data-theme="dark"
      data-language-line
      className={
        'flex items-center rounded-md ps-3 font-ui text-fg ' +
        (under
          ? 'mt-2 w-full bg-sunken'
          : // A small fullscreen has room under the top bar.
            'absolute top-16 left-2 z-30 max-w-[calc(100%-1rem)] bg-canvas/90 @lg:top-auto @lg:bottom-28 @lg:left-4')
      }
    >
      {way.line && (
        <p role="status" className="min-w-0 flex-1 text-body-m">
          {way.line}
        </p>
      )}
      <WayAction
        way={way}
        label={way.short}
        name={way.short === 'Trocar' ? way.action : undefined}
        className={button + ' text-control-m'}
      />
      <button
        type="button"
        aria-label="Fechar aviso"
        className={round + ' grid size-11 shrink-0 place-items-center'}
        onClick={close}
      >
        <InlineIcon name="close" className="size-5" />
      </button>
    </div>
  )
}

function WayAction({
  way: { app, href, store, press, onInstall },
  label,
  name,
  className,
}: {
  way: NonNullable<LanguageWay>
  label?: string
  /** The whole name of a button whose word is short. */
  name?: string
  className: string
}) {
  if (!label) return null
  if (app) return <FinderLink {...app} label={label} className={className} />
  if (href)
    return (
      <AppLink
        href={href}
        rel="noreferrer"
        className={className}
        {...(store && { target: '_blank', onClick: onInstall })}
      >
        {label}
      </AppLink>
    )
  return (
    <button
      type="button"
      aria-label={name}
      className={className}
      onClick={press}
    >
      {label}
    </button>
  )
}

/** In Voz, over the languages: what the line said, whole, for as long as it
 * holds. The app stays there while a file that plays here is looked for. */
export function LanguageInVoice({
  way,
  player: { preferredInApp, vlc },
}: {
  way: LanguageWay
  player: Pick<Controls, 'preferredInApp' | 'vlc'>
}) {
  return (
    <>
      {way && !way.app && (
        <section
          aria-label="Idioma pedido"
          className="flex flex-col items-start gap-2 text-body-m"
        >
          {way.note && <p className="text-fg-2">{way.note}</p>}
          <WayAction
            way={way}
            label={way.action}
            className={button + ' bg-lifted text-control-m'}
          />
          {way.cancel && (
            <button
              type="button"
              className={button + ' bg-lifted text-control-m'}
              onClick={way.cancel}
            >
              Cancelar
            </button>
          )}
        </section>
      )}
      <PreferredInApp offer={preferredInApp} primary={Boolean(vlc)} />
    </>
  )
}
