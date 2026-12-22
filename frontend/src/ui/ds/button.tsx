import {
  type ButtonHTMLAttributes,
  type ComponentProps,
  type ReactNode,
  useLayoutEffect,
  useRef,
} from 'react'
import type { ButtonSize, ButtonVariant, SeatState } from './button-class'
import { Icon, type IconName } from './icons'
import { ShadcnButton } from '../shadcn/button'

// The design system's buttons (#986). `primary` is the screen's one main action, the velvet seat's red (one per
// screen). `secondary` is every other action that matters: an outline on the raised surface. `quiet` is the small,
// frequent action (Limpar tudo, Pular): no box, the brand's ink; on its own row it takes `px-0`, so its words line up
// with the column (#1462). `danger` asks for care (Excluir): an outline in the error colour, never a red fill, so it
// never reads as the primary. Every size keeps the 44px tap target; `lg` is the full-width action at a sheet's foot,
// and `seat` a filter's chip, as in the app, which takes its colours from its state (`selected`, `excluded`) and not a
// variant.
// Both are shadcn's Button (`shadcn/button.tsx`), with the room's variants.

export function Button({
  variant,
  size,
  icon,
  className,
  children,
  type = 'button',
  ...rest
}: ComponentProps<'button'> & {
  variant?: ButtonVariant
  size?: ButtonSize
  /** A drawn icon before the words. */
  icon?: IconName
} & SeatState) {
  return (
    <ShadcnButton
      type={type}
      variant={variant}
      size={size}
      className={className}
      {...rest}
    >
      {icon && <Icon name={icon} size={20} />}
      {children}
    </ShadcnButton>
  )
}

/** A button that is only an icon: it needs a name for the screen reader. */
export function IconButton({
  icon,
  label,
  className,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  icon: IconName
  label: string
}) {
  return (
    <ShadcnButton
      size="icon"
      aria-label={label}
      className={className}
      {...rest}
    >
      <Icon name={icon} size={22} />
    </ShadcnButton>
  )
}

// The public shell imports this directly to avoid loading the button icons.
export { AppLink } from '../outside-shell'
export { FormButton } from '../shadcn/button'

// What a piece waits for, in the old world's tone (#995): the shape of a line of text, pulsing in `surface-2` as the
// shelves' tapes do, never the word "Carregando" on screen. The words stay for the screen reader, in the same place,
// so a status or a button keeps its name. `thin` is the line under a busy button's words (#1285): 2px in the words'
// own colour, faint, so it reads on the velvet as on the outline.

export function PendingLine({
  label,
  width = '8rem',
  thin = false,
}: {
  /** What waits, for the reader alone. */
  label: string
  /** The line's width: data of the piece it stands for. */
  width?: string
  /** A 2px line in the text's colour, under a button's words. */
  thin?: boolean
}) {
  return (
    <>
      <span className="sr-only">{label}</span>
      <span
        aria-hidden="true"
        style={{ width }}
        className={
          thin
            ? 'inline-block h-0.5 max-w-full animate-pulse rounded-full bg-current opacity-40 motion-reduce:animate-none'
            : 'inline-block h-[0.9em] max-w-full animate-pulse rounded-note bg-surface-2 align-middle motion-reduce:animate-none'
        }
      />
    </>
  )
}

// A button's words while its post is on the way (#1237, #1285): the words stay on screen, a thin pulsing line runs
// under them, and the button says it is busy (`aria-busy`, which `base.css` dims when the button is not disabled
// already). The line sits in the label's own box, absolutely, so the button keeps its size and the row around it does
// not move. The waiting words ("Salvando…") are the button's name while it waits, for the screen reader alone: the
// words on screen are hidden from it then, so it hears what happens and not the action twice.

export function BusyLabel({
  busy,
  label,
  pending,
}: {
  busy: boolean
  /** The button's words. */
  label: ReactNode
  /** What it waits for, for the reader. */
  pending: string
}) {
  const ref = useRef<HTMLSpanElement>(null)
  useLayoutEffect(() => {
    const button = ref.current?.closest('button, [role="button"]')
    if (!button) return
    if (busy) button.setAttribute('aria-busy', 'true')
    else button.removeAttribute('aria-busy')
  }, [busy])
  return (
    <span ref={ref} className="relative inline-block">
      <span aria-hidden={busy || undefined}>{label}</span>
      {busy ? (
        <span className="absolute inset-x-0 -bottom-1 flex justify-center leading-none">
          <PendingLine label={pending} width="100%" thin />
        </span>
      ) : null}
    </span>
  )
}
