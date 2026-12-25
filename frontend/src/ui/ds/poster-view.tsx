import {
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react'
import {
  TransformComponent,
  TransformWrapper,
  type ReactZoomPanPinchProps,
} from 'react-zoom-pan-pinch'
import { IconButton } from './button'
import { useBackClose } from './dismiss'
import ModalDialog from './modal-dialog'
import { TmdbImage } from './tmdb-image'

// A poster over the whole screen (#3495): the `cover` modal, so the focus stays in it and goes back to the poster, with
// react-zoom-pan-pinch for the pinch, the double tap, the wheel, the drag and the keys. The title page loads this file
// on the first tap of its poster (`ui/film-head.tsx`), and nothing else may import it.
//
// The library draws nothing: its own stylesheet stays out (`disableStyleInjection`), and it has no word on motion, so
// whoever asked for less gets each of its moves done at once (`motion`).

/** The poster at its whole height or width, whichever the screen ends first. */
const WHOLE = {
  width: 'min(100vw, calc(100dvh * 2 / 3))',
  aspectRatio: '2 / 3',
  objectFit: 'contain',
} as const

const LESS_MOTION = '(prefers-reduced-motion: reduce)'

function watchMotion(change: () => void) {
  const asked = window.matchMedia(LESS_MOTION)
  asked.addEventListener('change', change)
  return () => asked.removeEventListener('change', change)
}

/** How the library moves; with `still`, with no animation. */
function motion(still: boolean) {
  const time = still ? { animationTime: 0 } : {}
  return {
    // A notch of the wheel is half of the poster's size.
    wheel: { step: 0.005 },
    // Twice as big where she taps, and back.
    doubleClick: { mode: 'toggle', step: 1, ...time },
    keyboard: { disabled: false, panStep: 80, zoomStep: 0.5, ...time },
    zoomAnimation: { disabled: still },
    velocityAnimation: { disabled: still },
    // The poster never goes past its edges, so nothing is to align. Without
    // this, a tenth of a second after the wheel the library aligns to the
    // limits of that size, and stops short the way back that 0 has begun.
    autoAlignment: { sizeX: 0, sizeY: 0, ...time },
  } satisfies Partial<ReactZoomPanPinchProps>
}

/** The page under the poster keeps its place: a key the poster has no use for
 * (Page Down) would scroll it. */
function useStillPage() {
  useLayoutEffect(() => {
    const { style } = document.documentElement
    const before = style.overflow
    style.overflow = 'hidden'
    return () => {
      style.overflow = before
    }
  }, [])
}

/** The library counts a finger's taps itself: the `dblclick` some browsers send
 * after them would undo it. */
function useOwnTaps() {
  const finger = useRef(false)
  return {
    onPointerDownCapture: (event: { pointerType: string }) => {
      finger.current = event.pointerType !== 'mouse'
    },
    onDoubleClickCapture: (event: { stopPropagation: () => void }) => {
      if (finger.current) event.stopPropagation()
    },
  }
}

export type PosterViewProps = {
  title: string
  /** The poster's TMDB URL, at any width. */
  src: string
  /** The file the page already shows, until the big one comes. */
  shown?: string
  onClose: () => void
}

/** The largest poster the site serves, over the one already on the page, which
 * stays if the large one fails. */
function Picture({ src, shown }: Pick<PosterViewProps, 'src' | 'shown'>) {
  const [failed, setFailed] = useState(false)
  return (
    <TmdbImage
      src={failed && shown ? shown : src}
      onError={() => setFailed(true)}
      alt=""
      kind="poster"
      sizes="780px"
      load="priority"
      draggable={false}
      className="block max-w-none"
      style={{
        ...WHOLE,
        background: shown && `center / contain no-repeat url("${shown}")`,
      }}
    />
  )
}

/** What takes the gestures and the keys: the whole screen. A press around the
 * poster closes it. */
function Stage({
  name,
  onReady,
  onClose,
  ...picture
}: Omit<PosterViewProps, 'title'> & {
  name: string
  /** Gives what hears the keys, for the focus. */
  onReady: (stage: HTMLDivElement | null) => void
}) {
  const still = useSyncExternalStore(
    watchMotion,
    () => window.matchMedia(LESS_MOTION).matches,
    () => true,
  )
  const taps = useOwnTaps()
  return (
    <TransformWrapper
      {...motion(still)}
      maxScale={4}
      centerOnInit
      centerZoomedOut
      onInit={({ instance }) => onReady(instance.wrapperComponent)}
    >
      <TransformComponent
        disableStyleInjection
        wrapperClass="absolute inset-0 touch-none overflow-hidden focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-ink"
        contentClass="w-fit"
        wrapperProps={{
          role: 'img',
          'aria-label': name,
          onClick: (event) => {
            if (!(event.target instanceof HTMLImageElement)) onClose()
          },
          ...taps,
        }}
      >
        <Picture {...picture} />
      </TransformComponent>
    </TransformWrapper>
  )
}

export default function PosterView({ title, ...rest }: PosterViewProps) {
  const { onClose } = rest
  const name = `Pôster de ${title}`
  const hint = useId()
  const stage = useRef<HTMLDivElement>(null)
  useBackClose(true, onClose, stage)
  useStillPage()
  return (
    <ModalDialog
      open
      onClose={onClose}
      look="cover"
      label={name}
      describedBy={hint}
      initialFocus={stage}
    >
      <Stage
        name={name}
        onReady={(element) => {
          stage.current = element
        }}
        {...rest}
      />
      <div
        className="absolute left-3 z-10 rounded-full bg-raised"
        style={{ top: 'max(12px, env(safe-area-inset-top))' }}
      >
        <IconButton
          icon="close"
          label="Fechar"
          onClick={onClose}
          className="size-12"
        />
      </div>
      <p id={hint} className="sr-only">
        Com + e − você aproxima e afasta, com as setas você move e com 0 volta
        ao tamanho inteiro.
      </p>
    </ModalDialog>
  )
}
