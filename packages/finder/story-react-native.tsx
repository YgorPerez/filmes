// `react-native` in the Storybook (#2722, ADR 0008): `frontend/.storybook/vite.config.ts`
// sends every finder import of it here, and this file's own import of it to
// uniwind's web components over react-native-web. What follows is what the
// web lacks: the TV's focus guide, Android's Back, the native node handle,
// its toast, the name `global` and the APK's `asset:/` images, which
// the build draws from the site's icons (`frontend/scripts/finder-assets.ts`).
import {
  createContext,
  use,
  useEffect,
  useEffectEvent,
  useRef,
  type ComponentProps,
  type ComponentRef,
  type ReactElement,
  type ReactNode,
  type Ref,
} from 'react'
import {
  Image as WebImage,
  Modal as WebModal,
  Pressable as WebPressable,
  ScrollView as WebScrollView,
  StyleSheet,
  Text as WebText,
  useWindowDimensions as useWebDimensions,
  View,
} from 'react-native'
import { renderToStaticMarkup } from 'react-dom/server'
import { Icon, InlineIcon, type IconName } from '../../frontend/src/ui/ds/icons'
import { Logo } from '../../frontend/src/ui/ds/logo'
import { flagNames, flagSvg } from './language-flags'
import { drawableSvg, REMOTE_ICONS } from './player-drawable'
import { sealNames, sealSvg } from './prizes'
import { theme } from './theme'

export * from 'react-native'

/** What a library written for React Native calls the page's own object, as
 * Metro gives it on a device: FlashList asks it for its frames (#3472), and
 * Reanimated as it loads (#3482). Both import `react-native`, so this runs
 * first. */
Object.assign(globalThis, { global: globalThis })

/** As on the phone (#3769): react-native-tvos 0.88 reads its native module
 * without `.default`, so every call throws. The web's works, and hid it. */
export const Vibration = {
  vibrate() {
    throw new TypeError('undefined is not a function')
  },
}

/** The phone's font size, which a browser does not have: a story gives one, and a `Text` grows by it up to its
 * `maxFontSizeMultiplier`, as on Android. */
export const FontScale = createContext(1)

export function useWindowDimensions() {
  const fontScale = use(FontScale)
  return { ...useWebDimensions(), fontScale }
}

export function Text({
  onTextLayout,
  ...props
}: ComponentProps<typeof WebText>) {
  const { maxFontSizeMultiplier, children } = props
  const text = useTextLayout(onTextLayout, children)
  const zoom = Math.min(use(FontScale), maxFontSizeMultiplier || Infinity)
  if (zoom === 1) return <WebText {...props} {...text} />
  return (
    // One inside another grew with it.
    <FontScale value={1}>
      <WebText {...props} {...text} style={[props.style, { zoom } as object]} />
    </FontScale>
  )
}

/** `onTextLayout` as Android tells it, which react-native-web does not (#3471):
 * the lines of the text as it is drawn, so one held to some lines tells no
 * more than those, the last ending in the ellipsis. Only how many lines there
 * are and whether the text is whole are true here; the words are not split.
 *
 * Told in the next frame, as Android tells it after the layout and not during
 * it: a synopsis found to be cut may be drawn whole at once, and a text that
 * grows inside the observer's callback is the browser's "ResizeObserver loop"
 * error. Other `words` in the same box are told too, as Android tells them: a
 * list draws another text in it (#3472). */
function useTextLayout(
  tell: ComponentProps<typeof WebText>['onTextLayout'],
  words: ReactNode,
): { ref?: Ref<ComponentRef<typeof WebText>> } {
  const node = useRef<ComponentRef<typeof WebText>>(null)
  const told = useEffectEvent(() => {
    const box = node.current as unknown as HTMLElement | null
    // The text left the page before its frame came.
    if (!box) return
    const said = box.textContent
    const whole = box.scrollHeight <= box.clientHeight
    const count = Math.round(
      box.clientHeight / parseFloat(getComputedStyle(box).lineHeight),
    )
    const lines = Array.from({ length: Math.max(1, count) }, (_, at) => ({
      text: at ? '' : whole ? said : said.slice(0, -1) + '…',
    }))
    type Told = Parameters<NonNullable<typeof tell>>[0]
    tell?.({ nativeEvent: { lines } } as unknown as Told)
  })
  const hears = !!tell
  const frame = useRef(0)
  const tellSoon = useEffectEvent(() => {
    cancelAnimationFrame(frame.current)
    frame.current = requestAnimationFrame(() => told())
  })
  const last = useRef(words)
  useEffect(() => {
    if (last.current === words) return
    last.current = words
    if (hears) tellSoon()
  })
  useEffect(() => {
    if (!hears) return
    const observer = new ResizeObserver(() => tellSoon())
    observer.observe(node.current as unknown as HTMLElement)
    return () => {
      cancelAnimationFrame(frame.current)
      observer.disconnect()
    }
  }, [hears])
  return hears ? { ref: node } : {}
}

/** Where a focus guide sends the remote, and the piece that had it last. */
type Guide = HTMLElement & { tvEntry?: HTMLElement; tvLast?: HTMLElement }

/** The TV's focus guide: on the web, focus moves by itself. It takes no
 * `className` on a device, so none here either (#2918). Where Up and Right stop
 * is in the page, for a story to read (#3421, #3966), and one with `autoFocus`
 * gives the focus asked of it to its destination, the piece that had it last or
 * its first one, as Android does. */
export function TVFocusGuideView({
  autoFocus,
  trapFocusUp,
  trapFocusLeft: _left,
  trapFocusRight,
  onFocus,
  ...props
}: ComponentProps<typeof View> & {
  autoFocus?: boolean
  trapFocusUp?: boolean
  trapFocusLeft?: boolean
  trapFocusRight?: boolean
}) {
  const says = {
    dataSet: {
      trapUp: trapFocusUp,
      trapRight: trapFocusRight,
      guides: autoFocus,
    },
  }
  return (
    <View
      {...props}
      {...says}
      onFocus={(event) => {
        const guide = event.currentTarget as unknown as Guide
        guide.tvLast = event.target as unknown as HTMLElement
        onFocus?.(event)
      }}
      className={undefined}
    />
  )
}

/** Whether Android brings what takes the focus into view, for a story to read:
 * a browser always does (#3963). */
export function ScrollView(props: ComponentProps<typeof WebScrollView>) {
  const { scrollsChildToFocus = true } = props
  const says = { dataSet: { bringsFocus: scrollsChildToFocus } }
  return <WebScrollView {...props} {...says} />
}

/** The TV's remote, as react-native-tvos tells it: a short press as the key
 * comes up, a held one as it starts and as it ends. */
export function useTVEventHandler(
  hear: (event: { eventType: string; eventKeyAction: number }) => void,
) {
  // Keep the same press across renders, including the one caused by keydown.
  const notify = useEffectEvent(hear)
  useEffect(() => {
    let held = false
    const tell = (event: KeyboardEvent) => {
      const side = /^Arrow(Left|Right)$/.exec(event.key)?.[1]
      const down = event.type === 'keydown'
      if (!side || (down && (held || !event.repeat))) return
      notify({
        eventType: down || held ? 'long' + side : side.toLowerCase(),
        eventKeyAction: down ? 0 : 1,
      })
      held = down
    }
    window.addEventListener('keydown', tell)
    window.addEventListener('keyup', tell)
    return () => {
      window.removeEventListener('keydown', tell)
      window.removeEventListener('keyup', tell)
    }
  }, [])
}

/** What took the focus behind an open Modal. Each Android window keeps a focus
 * of its own; react-native-web's Modal holds the page's one until it is gone. */
let behind: HTMLElement | undefined

function takeFocus(piece: HTMLElement) {
  piece.focus()
  if (document.activeElement !== piece) behind = piece
}

/** What react-native-tvos gives every View to take the remote's focus. */
Object.assign(HTMLElement.prototype, {
  requestTVFocus(this: Guide) {
    const first =
      this.dataset.guides === 'true'
        ? (this.tvEntry ??
          (this.tvLast?.isConnected ? this.tvLast : undefined) ??
          this.querySelector<HTMLElement>('[tabindex="0"]'))
        : this
    if (first) takeFocus(first)
  },
  /** Where the remote goes as it comes into a focus guide, for a story to
   * read (#3955). */
  setDestinations(this: Guide, [first]: HTMLElement[]) {
    this.tvEntry = first
    if (first?.dataset.testid) this.dataset.goesTo = first.dataset.testid
    else delete this.dataset.goesTo
  },
})

/** A browser starts the focus nowhere: the piece the TV's remote starts on
 * says so, for a story to read (#3421), and so does what a screen reader is
 * told of a piece, which react-native-web drops (#3423). */
export function Pressable({
  hasTVPreferredFocus,
  ...props
}: ComponentProps<typeof WebPressable>) {
  const says = {
    dataSet: {
      tvFocus: hasTVPreferredFocus || undefined,
      hint: props.accessibilityHint,
    },
  }
  return <WebPressable {...props} {...says} />
}

/** No native node on the web: React Native Reusables' primitives (#2748)
 * ask for one to move the screen reader's focus, which the browser moves
 * by itself. react-native-web's own throws. */
export function findNodeHandle() {
  return null
}

type BackListener = () => boolean | null | undefined
const backListeners: BackListener[] = []

/** Android's Back, which a browser does not have: react-native-web's
 * warns. `hardwareBack` asks the last listener first, as React Native does. */
export const BackHandler = {
  addEventListener(_: string, listener: BackListener) {
    backListeners.push(listener)
    return {
      remove() {
        const at = backListeners.indexOf(listener)
        if (at >= 0) backListeners.splice(at, 1)
      },
    }
  },
  exitApp: () => undefined,
}

const openModals: (() => void)[] = []

/** react-native-web's Modal, whose Back `hardwareBack` finds. */
export function Modal(props: ComponentProps<typeof WebModal>) {
  const { visible = true, onRequestClose } = props
  const requestClose = useEffectEvent(() =>
    onRequestClose?.({} as Parameters<typeof onRequestClose>[0]),
  )
  useEffect(() => {
    if (!visible) return
    const close = () => requestClose()
    openModals.push(close)
    return () => void openModals.splice(openModals.indexOf(close), 1)
  }, [visible])
  return (
    <WebModal
      {...props}
      onDismiss={() => {
        props.onDismiss?.()
        behind?.focus()
        behind = undefined
      }}
    />
  )
}

/** The device's Back, by Android's route: the window of the Modal on top
 * takes it and only asks to close (`ReactModalHostView`), and with none open
 * it goes to the listeners. Returns whether anyone took it. */
export function hardwareBack() {
  const modal = openModals.at(-1)
  if (modal) {
    modal()
    return true
  }
  return [...backListeners].reverse().some((listener) => listener())
}

/** Android's toast, which a browser does not have. */
export const ToastAndroid = { show: () => undefined, SHORT: 0, LONG: 1 }

/** A transparent pixel in place of an `asset:/` image. */
const NOTHING =
  'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'

/** An icon as finder-assets.ts draws it, where transparent pixels would show
 * nothing of what a story is for. */
const drawn = (name: IconName, filled = false, viewBox = '0 0 24 24') =>
  picture(<Icon name={name} filled={filled} />, viewBox)

const picture = (icon: ReactElement, viewBox = '0 0 24 24') =>
  'data:image/svg+xml,' +
  encodeURIComponent(
    renderToStaticMarkup(icon)
      .replaceAll('currentColor', 'white')
      .replace(
        /viewBox="[^"]*"/,
        `xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}"`,
      ),
  )

/** The logo in the dark theme's colours, which an image takes from no class. */
const { logoFront, logoShade, logoFold, fg } = theme.color
const WORDMARK =
  'data:image/svg+xml,' +
  encodeURIComponent(
    renderToStaticMarkup(<Logo />)
      .replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"')
      .replace('class="fill-logo-front"', `fill="${logoFront}"`)
      .replace('class="fill-logo-shade"', `fill="${logoShade}"`)
      .replace('class="fill-logo-fold"', `fill="${logoFold}"`)
      .replace('currentColor', fg),
  )

/** The Android player's own icons, on the TV's remote (#3764). */
const DRAWABLES = import.meta.glob<string>(
  './modules/finder-device/android/src/main/res/drawable/player_*.xml',
  { query: '?raw', import: 'default', eager: true },
)
const playerIcon = (name: string) =>
  'data:image/svg+xml,' +
  encodeURIComponent(
    drawableSvg(
      Object.entries(DRAWABLES).find(([file]) =>
        file.endsWith(`/player_${name}.xml`),
      )![1],
    ),
  )

const STAR = '3 3 18 18'

const DRAWN: Record<string, string> = {
  'asset:/star.png': drawn('star', false, STAR),
  'asset:/star-full.png': drawn('star', true, STAR),
  'asset:/heart.png': drawn('heart'),
  'asset:/heart-full.png': drawn('heart', true),
  'asset:/comment.png': drawn('comment'),
  // The vote's (#3313).
  'asset:/eyeCheck.png': picture(<InlineIcon name="eyeCheck" />),
  'asset:/people.png': picture(<InlineIcon name="people" />),
  ...Object.fromEntries(
    (['back', 'check', 'close', 'more', 'undo'] as const).map((name) => [
      `asset:/${name}.png`,
      drawn(name),
    ]),
  ),
  ...Object.fromEntries(
    REMOTE_ICONS.map((name) => [`asset:/player-${name}.png`, playerIcon(name)]),
  ),
  ...Object.fromEntries(
    flagNames.map((flag) => [
      `asset:/flag-${flag}.png`,
      'data:image/svg+xml,' + encodeURIComponent(flagSvg(flag)),
    ]),
  ),
  // The prizes' seals (#4526).
  ...Object.fromEntries(
    sealNames.map((seal) => [
      `asset:/seal-${seal}.png`,
      'data:image/svg+xml,' + encodeURIComponent(sealSvg(seal)),
    ]),
  ),
  // The TV menu's (#3263).
  'asset:/finder.png': WORDMARK,
  ...Object.fromEntries(
    (
      ['today', 'explore', 'search', 'you', 'film', 'friends', 'flag'] as const
    ).map((name) => [`asset:/${name}.png`, drawn(name)]),
  ),
}

/** A country's flag (#4516) is the site's file, which finder-assets.ts draws. */
const packagedPicture = (uri: string) =>
  uri.startsWith('asset:/country-')
    ? uri.replace('asset:/country-', '/flags/').replace(/png$/, 'svg')
    : (DRAWN[uri] ?? NOTHING)

export function Image(props: ComponentProps<typeof WebImage>) {
  const { source } = props
  const packaged =
    typeof source === 'object' &&
    source !== null &&
    'uri' in source &&
    source.uri?.startsWith('asset:/')
  // The app tints its icons by `style`, as React Native takes it, and
  // react-native-web warns at that: it takes the tint as a prop.
  const { tintColor, ...style } = StyleSheet.flatten(props.style) ?? {}
  return (
    <WebImage
      {...props}
      style={style}
      tintColor={props.tintColor ?? tintColor}
      source={packaged ? { uri: packagedPicture(source.uri!) } : source}
    />
  )
}

Image.prefetch = (picture: string): Promise<boolean> =>
  WebImage.prefetch(picture)
