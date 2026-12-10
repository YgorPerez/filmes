import type { ReactNode } from 'react'
import { cx } from './cx'
import { Icon } from './icons'

// A notice in the page (#993): what the last form did, or what is true of
// the page for whoever reads it ("só você vê esta página"). It stays where
// it is, beside what it is about, unlike the toast. `ok` says something
// went through, with the check; `alert` is a refusal or a failure, with the
// alert mark and `role="alert"`; `info` is a plain fact, a polite status.
// Never told by colour alone: the mark and the words say it.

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
