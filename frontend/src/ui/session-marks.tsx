import { useEffect, useRef, useState, type ReactNode } from 'react'
import { cx } from './ds/cx'
import { TmdbImage, type ImageLoad } from './kit/tmdb-image'
import { APP_PICK, EARLIER_ADDITIONS } from './session-marks.copy'

// The marks of the Hoje screens in the Sala de cinema (#991, DESIGN.md),
// with the props of the Locadora's kit pieces they replace there (the
// price sticker, the state stickers, the tape, the shelf label and the
// hand note), so the Cartaz, the Link da Sessão and its swipe read the same
// way and the other tabs keep theirs until they move. Flat, no turn, no
// sticker colour: a state is a word on a chip, and only what the app
// thinks of a film (novo, escolha do app) wears the aisle light.

/** The film's number in the list: a small outlined square, tabular. */
export function PriceSticker({
  children,
  compact = false,
  className = '',
}: {
  children: ReactNode
  compact?: boolean
  className?: string
}) {
  return (
    <span
      className={cx(
        'inline-grid shrink-0 place-items-center rounded-sm border border-line-strong bg-raised text-fg tabular-nums',
        compact ? 'size-6 text-control-s' : 'size-8 text-title-s',
        className,
      )}
    >
      {children}
    </span>
  )
}

const KINDS = {
  /** What came in since: the app's word, in the aisle light. */
  new: 'bg-mark text-on-mark',
  /** Trocado: the taken seat. */
  swap: 'bg-excluded text-on-excluded',
  /** Sim: what she chose, in velvet. */
  yes: 'bg-brand text-on-brand',
  /** Já vi of every Presente: an outline, no colour. */
  seen: 'border-2 border-fg bg-raised text-fg',
  /** Escolha do app (#1001): the app's word. */
  pick: 'bg-mark text-on-mark',
} as const

/** A state word on the cover: novo, trocar, sim, já vi, escolha do app. */
export function Sticker({
  kind,
  children,
  className = '',
}: {
  kind: keyof typeof KINDS
  children: ReactNode
  className?: string
}) {
  return (
    <span
      className={cx(
        'inline-block rounded-xs px-1.5 py-0.5 text-overline uppercase',
        KINDS[kind],
        className,
      )}
    >
      {children}
    </span>
  )
}

/** The word on the novo seal. */
export const NEW_STICKER = 'novo'

/** Novo, on any film that came in (#380). */
export function NewSticker({ className = '' }: { className?: string }) {
  return (
    <Sticker kind="new" className={className}>
      {NEW_STICKER}
    </Sticker>
  )
}

/** The seal on the film the engine would have put first (#1001). */
export function AppPickSeal({ className = '' }: { className?: string }) {
  return (
    <Sticker kind="pick" className={className}>
      {APP_PICK.seal}
    </Sticker>
  )
}

/** The first letter or digit of a title, for a cover too small for it. */
const initialOf = (title: string) =>
  /[\p{L}\p{N}]/u.exec(title)?.[0]?.toLocaleUpperCase('pt-BR') ?? ''

/** A film's cover, 2:3: the poster or, without one (or when it fails to
 * load), the title set condensed on the sunken tone; a `small` cover gets
 * the initial. Decorative: the title is always written beside it. */
export function FilmCover({
  poster,
  title,
  sizes,
  load = 'lazy',
  small = false,
  className = '',
}: {
  poster: string | null
  title: string
  sizes: string
  load?: ImageLoad
  small?: boolean
  className?: string
}) {
  const [broken, setBroken] = useState(false)
  const image = useRef<HTMLImageElement>(null)
  // A poster that failed before hydration fired no onError React saw.
  useEffect(() => {
    const img = image.current
    if (img?.complete && img.naturalWidth === 0) setBroken(true)
  }, [])
  return (
    <div
      className={cx(
        'relative aspect-[2/3] overflow-hidden rounded-md bg-sunken',
        className,
      )}
    >
      {poster && !broken ? (
        <TmdbImage
          ref={image}
          src={poster}
          kind="poster"
          sizes={sizes}
          load={load}
          alt=""
          onError={() => setBroken(true)}
          className="absolute inset-0 size-full object-cover"
        />
      ) : (
        <span
          aria-hidden="true"
          className={cx(
            'absolute inset-0 flex p-2 text-fg font-stretch-condensed',
            small
              ? 'items-center justify-center text-title-m'
              : 'items-end text-poster-title',
          )}
        >
          <span className="line-clamp-4">
            {small ? initialOf(title) : title}
          </span>
        </span>
      )}
    </div>
  )
}

/** The night's request in words, one line of facts ("Vocês dois · até
 * 2h05 · leve"); `label` is what a screen reader hears. Then what the
 * Dono said and what she added, each a quote of her own. */
export function ShelfLabel({
  items,
  label,
  note,
  added = [],
  single = false,
  tag,
}: {
  items: readonly string[]
  label?: string
  note?: string | null
  added?: readonly string[]
  /** The kit's size switch; one size here. */
  compact?: boolean | 'narrow'
  /** One line, cut with an ellipsis. */
  single?: boolean
  /** A short word beside the line: the version ("v2"). */
  tag?: string
}) {
  return (
    <div className="flex flex-col items-start gap-2">
      <div className="flex max-w-full items-baseline gap-2">
        <p
          role="img"
          aria-label={label ?? items.join(' · ')}
          className={cx('min-w-0 text-title-s text-fg', single && 'truncate')}
        >
          {items.map((item, index) => (
            <span key={item}>
              {index > 0 && <span aria-hidden="true"> · </span>}
              <span>{item}</span>
            </span>
          ))}
        </p>
        {tag && <span className="shrink-0 text-caption text-fg-2">{tag}</span>}
      </div>
      {note && <HandNote>{note}</HandNote>}
      <Added added={added} />
    </div>
  )
}

/** What she added since: the last acrescentar shows, the earlier ones
 * fold behind "pedido anterior" (#1092), so the request reads as it is
 * now. */
function Added({ added }: { added: readonly string[] }) {
  const last = added.at(-1)
  if (last === undefined) return null
  const earlier = added.slice(0, -1)
  return (
    <>
      {earlier.length > 0 && (
        <details className="max-w-full">
          <summary className="flex min-h-touch cursor-pointer list-none items-center text-caption font-semibold text-fg underline underline-offset-2 [&::-webkit-details-marker]:hidden">
            {EARLIER_ADDITIONS}
          </summary>
          <div className="flex flex-col items-start gap-2 pb-2">
            {earlier.map((words) => (
              <HandNote key={words}>{`+ ${words}`}</HandNote>
            ))}
          </div>
        </details>
      )}
      <HandNote>{`+ ${last}`}</HandNote>
    </>
  )
}

/** What the Dono wrote, as she wrote it, on the sunken tone. */
export function HandNote({
  children,
}: {
  children: string
  compact?: boolean | 'narrow'
  tilt?: 'left' | 'right'
}) {
  return (
    <p className="rounded-md bg-sunken px-3 py-2 text-body-m text-pretty text-fg">
      {children}
    </p>
  )
}
