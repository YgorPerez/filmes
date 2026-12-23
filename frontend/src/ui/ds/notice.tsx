import type { ReactNode } from 'react'
import { cx } from './cx'
import { Icon, InlineIcon, type IconName } from './icons'

// A notice in the page (#993): what the last form did, or what is true of the page for whoever reads it ("só você vê
// esta página"). It stays where it is, beside what it is about, unlike the toast. `ok` says something went through,
// with the check; `alert` is a refusal or a failure, with the alert mark and `role="alert"`; `info` is a plain fact,
// a polite status. Never told by colour alone: the mark and the words say it.

export type NoticeTone = 'info' | 'ok' | 'alert'

export function Notice({
  tone = 'info',
  as: Tag = 'p',
  className,
  children,
}: {
  tone?: NoticeTone
  /** `div` when the children are blocks, such as a list. */
  as?: 'p' | 'div'
  className?: string
  children: ReactNode
}) {
  return (
    <Tag
      role={tone === 'alert' ? 'alert' : 'status'}
      className={cx(
        'flex items-start gap-2.5 rounded-md border px-3.5 py-3 font-ui text-body-m text-pretty text-fg',
        tone === 'alert' ? 'border-error bg-raised' : 'border-line bg-raised',
        className,
      )}
    >
      {tone === 'ok' && (
        <Icon name="check" size={20} className="mt-px shrink-0 text-ok" />
      )}
      {tone === 'alert' && (
        <Icon name="alert" size={20} className="mt-px shrink-0 text-error" />
      )}
      {Tag === 'p' ? (
        <span className="min-w-0">{children}</span>
      ) : (
        <div className="min-w-0">{children}</div>
      )}
    </Tag>
  )
}

// What a Dono screen says about the last thing it did: the alert (ink and the alert icon, no sticker colour) for a
// refusal or a failure, and the notice for what went through. The alert is a box with a 1.5px `ink` outline; `strip`
// drops the box for the shell's strip under the top bar, and `className` adds the place's own (the surface on a card,
// the width).

export function Alert({
  strip = false,
  className = '',
  children,
}: {
  strip?: boolean
  className?: string
  children: ReactNode
}) {
  const box = strip
    ? ''
    : 'rounded-field border-(length:--border-width-stroke) border-ink px-lg py-md'
  return (
    <p
      role="alert"
      className={`flex items-start gap-sm text-ink ${box} ${className}`}
    >
      <InlineIcon name="alert" className="mt-px size-[18px]" />
      <span>{children}</span>
    </p>
  )
}

export function PlainNotice({ children }: { children: ReactNode }) {
  return (
    <p
      role="status"
      className="rounded-field border border-rule bg-surface-2 px-3 py-2.5"
    >
      {children}
    </p>
  )
}

/** What a form posted by `fetch` says when its post got no answer to go
 * by (`useMutationSubmit`'s `failed`): the server may have done it, so the Dono
 * looks before sending it again. */
export const POST_FAILED =
  'Não deu para confirmar o envio. Confira a conexão e, se nada mudou, tente de novo.'

export function PostFailed({ failed }: { failed: boolean }) {
  return failed ? <Alert>{POST_FAILED}</Alert> : null
}

// An empty state (#986): the place says what would be here, why it is empty, and the one thing that fills it. Never a
// shrug, never a joke: "Nenhum filme com esses filtros" and the filter to take out, not "Ops!".

export function EmptyState({
  icon,
  title,
  titleAs: Title = 'h2',
  children,
  action,
}: {
  icon: IconName
  title: string
  /** `h1` when the empty state is the whole page (a 404). */
  titleAs?: 'h1' | 'h2'
  /** One or two sentences: why it is empty. */
  children: ReactNode
  /** The one action that fills it. */
  action?: ReactNode
}) {
  return (
    <div className="mx-auto flex max-w-[340px] flex-col items-center px-4 pt-section text-center font-ui text-fg">
      <span className="mb-4 inline-flex size-14 items-center justify-center rounded-t-seat-top rounded-b-seat-bottom bg-sunken text-fg-2">
        <Icon name={icon} size={28} />
      </span>
      <Title className="text-title-m text-balance">{title}</Title>
      <div className="mt-2 text-body-m text-pretty text-fg-2">{children}</div>
      {action && <div className="mt-5">{action}</div>}
    </div>
  )
}
