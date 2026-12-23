import type { KeyboardEvent, ReactNode } from 'react'
import { UIManager } from 'react-native-web'

function move(event: KeyboardEvent) {
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
  const current = event.target
  if (!(current instanceof HTMLAnchorElement)) return
  const list = current.closest('ol')
  if (!list) return
  const links = Array.from(list.querySelectorAll('a'))
  const columns = getComputedStyle(list).gridTemplateColumns.split(' ').length
  const step = new Map([
    ['ArrowRight', 1],
    ['ArrowLeft', -1],
    ['ArrowUp', -columns],
    ['ArrowDown', columns],
  ]).get(event.key)
  if (!step) return
  const next = links[links.indexOf(current) + step]
  if (next) {
    event.preventDefault()
    UIManager.focus(next)
  }
}

export function ShelfFrame({
  children,
}: {
  children: ReactNode
  stacked?: boolean
}) {
  return <div onKeyDown={move}>{children}</div>
}

export function Identity({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-1 flex-col justify-end">{children}</div>
  )
}

export function Title({
  as: Heading,
  children,
}: {
  as: 'h1' | 'h2'
  children: string
}) {
  return (
    <Heading
      // A title of a sentence would fill a phone's first screen.
      className={
        (children.length > 48 ? 'text-title-l' : 'text-display') +
        ' text-balance break-words font-stretch-condensed @min-[40rem]:text-display-wide'
      }
    >
      {children}
    </Heading>
  )
}

export function Original({ children }: { children: string }) {
  return <p className="mt-1 text-caption text-fg-2">{children}</p>
}

export function Facts({
  children,
  badge,
}: {
  children: string
  badge: ReactNode
}) {
  return (
    <p className="mt-2 flex flex-wrap items-center gap-2 text-caption text-fg-2 tabular-nums">
      <span>{children}</span>
      {badge}
    </p>
  )
}
