import { useState, type KeyboardEvent, type ReactNode } from 'react'
import { reportFailure } from './failure-report'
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

/** Same sRGB luminance and aspect limits as FilmLogo.kt. The browser can
 * inspect only a CORS-enabled picture, and only after it has loaded. */
function readable(image: HTMLImageElement) {
  if (image.naturalWidth < image.naturalHeight * 1.3) return false
  const canvas = document.createElement('canvas')
  canvas.width = 64
  canvas.height = 64
  const context = canvas.getContext('2d')
  if (!context) {
    reportFailure({ operation: 'page', code: 'logo_canvas' })
    return false
  }
  context.imageSmoothingEnabled = false
  context.drawImage(image, 0, 0, 64, 64)
  const { data } = context.getImageData(0, 0, 64, 64)
  let drawn = 0
  let light = 0
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3]! < 128) continue
    drawn++
    const luminance =
      0.2126 * linear(data[i]!) +
      0.7152 * linear(data[i + 1]!) +
      0.0722 * linear(data[i + 2]!)
    if (luminance >= 0.15) light++
  }
  return drawn > 0 && light * 2 >= drawn
}

function linear(channel: number) {
  const value = channel / 255
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
}

function WebLogo({ url, title }: { url: string; title: string }) {
  const [shown, show] = useState(false)
  return (
    <>
      <span className={shown ? 'sr-only' : undefined}>{title}</span>
      <img
        hidden={!shown}
        crossOrigin="anonymous"
        src={url}
        alt=""
        decoding="async"
        data-theme="dark"
        className="max-h-16 max-w-full rounded-sm bg-canvas p-1 @min-[40rem]:max-h-24"
        onLoad={(event) => {
          try {
            show(readable(event.currentTarget))
          } catch (error) {
            reportFailure({ operation: 'page', code: 'logo_pixels', error })
          }
        }}
        onError={() => {
          show(false)
          reportFailure({ operation: 'page', code: 'logo_load' })
        }}
      />
    </>
  )
}

export function Title({
  as: Heading,
  logo,
  children,
}: {
  logo?: string | null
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
      {logo ? <WebLogo key={logo} url={logo} title={children} /> : children}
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
