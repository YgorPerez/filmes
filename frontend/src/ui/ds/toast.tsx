import {
  createContext,
  use,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type FocusEvent,
  type ReactNode,
} from 'react'
import { cx } from './cx'
import { Icon } from './icons'

// The toast (#986): what just happened, in one line, over the tab bar, with
// at most one action (Desfazer). It is a polite status, so the screen reader
// says it without taking the focus. It never carries an error the person
// must act on: that stays on the screen, next to what failed. Who shows it
// decides when it goes; the region keeps one at a time. With `closeAfter`,
// it closes by itself after that many milliseconds, held while the
// pointer is over it or the focus is in it (#1043); a new toast keyed
// apart starts its own time. The focus anywhere in its region holds it
// too, the region itself included, where `focusOnMount` parks a screen
// reader (#1286): the time runs once the focus leaves. `neutral` is the
// inverted bar; `ok` says something went through in the page's ok Notice
// (`notice.tsx`): raised, the 1px line and the check (#1351).

/** Whether the focus is in the toast's region (#1286). */
const RegionFocus = createContext(false)

export function ToastRegion({
  children,
  focusOnMount = false,
  docked = false,
}: {
  children?: ReactNode
  /** In a screen's own action bar, at its top, instead of floating over
   * the page: a bar and a toast stacked read as two bars (#1449). */
  docked?: boolean
  /** Takes the focus once, when it first shows, for a toast that answers
   * a send the page came back from: a screen reader hears what changed,
   * and the next Tab reaches its buttons (#1091, #1217). */
  focusOnMount?: boolean
}) {
  const region = useRef<HTMLDivElement>(null)
  const [focused, setFocused] = useState(false)
  useEffect(() => {
    if (focusOnMount) region.current?.focus({ preventScroll: true })
  }, [focusOnMount])
  // `ds-toast-region` rises above a screen's own action bar (tokens.css);
  // docked, it is in that bar and does not float (#1449).
  return (
    <div
      ref={region}
      role="status"
      aria-live="polite"
      tabIndex={focusOnMount ? -1 : undefined}
      onFocus={() => setFocused(true)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null))
          setFocused(false)
      }}
      className={
        docked
          ? 'ds-toast-region flex justify-center outline-none'
          : 'ds-toast-region pointer-events-none fixed inset-x-0 bottom-toast-lift z-20 flex justify-center px-4 outline-none min-[900px]:bottom-6'
      }
    >
      <RegionFocus value={focused}>{children}</RegionFocus>
    </div>
  )
}

export function Toast({
  message,
  action,
  onAction,
  onClose,
  tone = 'neutral',
  closeAfter,
}: {
  message: string
  action?: string
  onAction?: () => void
  onClose?: () => void
  tone?: 'neutral' | 'ok'
  /** Closes itself (`onClose`) after this many milliseconds. */
  closeAfter?: number
}) {
  const held = useHeld()
  const inRegion = use(RegionFocus)
  const holding = held.on || inRegion
  const close = useEffectEvent(() => onClose?.())
  const look = LOOKS[tone]
  useEffect(() => {
    if (closeAfter === undefined || holding) return
    const timer = setTimeout(close, closeAfter)
    return () => clearTimeout(timer)
  }, [closeAfter, holding])
  return (
    <div
      {...held.handlers}
      className={cx(
        'ds-toast pointer-events-auto flex min-h-12 w-full max-w-[420px] items-center gap-2 rounded-md py-1.5 pr-1.5 pl-4 font-ui',
        look.box,
      )}
    >
      {tone === 'ok' && (
        <Icon name="check" size={18} className="shrink-0 text-ok" />
      )}
      <p className="flex-1 text-body-m">{message}</p>
      {action && (
        <button
          type="button"
          onClick={onAction}
          className={cx(
            'inline-flex min-h-11 cursor-pointer items-center gap-1 rounded-sm px-3 text-control-s underline underline-offset-4 focus-visible:outline-2',
            look.outline,
          )}
        >
          {action}
        </button>
      )}
      {onClose && (
        <button
          type="button"
          aria-label="Fechar aviso"
          onClick={onClose}
          className={cx(
            'inline-flex size-11 cursor-pointer items-center justify-center rounded-sm focus-visible:outline-2',
            look.outline,
          )}
        >
          <Icon name="close" size={18} />
        </button>
      )}
    </div>
  )
}

/** Each tone's surface, and the ring of its buttons on it. */
const LOOKS = {
  neutral: {
    box: 'bg-excluded text-on-excluded',
    outline: 'focus-visible:outline-on-excluded',
  },
  ok: {
    box: 'border border-line bg-raised text-fg',
    outline: 'focus-visible:outline-brand-ink',
  },
} as const

/** Whether the pointer is over the toast or the focus is in it. */
function useHeld() {
  const [over, setOver] = useState(false)
  const [focused, setFocused] = useState(false)
  return {
    on: over || focused,
    handlers: {
      onPointerEnter: () => setOver(true),
      onPointerLeave: () => setOver(false),
      onFocus: () => setFocused(true),
      onBlur: (event: FocusEvent<HTMLDivElement>) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null))
          setFocused(false)
      },
    },
  }
}
