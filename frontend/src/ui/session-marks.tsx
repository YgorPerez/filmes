import { useEffect, useRef, useState, type ReactNode } from 'react'
import { cx } from './ds/cx'
import { coverWordStyle } from './ds/cover-title'
import { TmdbImage, type ImageLoad } from './kit/tmdb-image'
import { echoes } from './billboard-request'
import { ANNOTATION, APP_PICK, EARLIER_ADDITIONS } from './session-marks.copy'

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

/** A film's cover, 2:3: the poster or, without one (or when it fails to
 * load), the title set condensed on the sunken tone from the top, at any
 * width: the type shrinks with the cover (`cover-title`), so a narrow one
 * in a numbered row reads as a title, never as a letter beside the number
 * (#1225). Decorative: the title is always written beside it. */
export function FilmCover({
  poster,
  title,
  sizes,
  load = 'lazy',
  className = '',
}: {
  poster: string | null
  title: string
  sizes: string
  load?: ImageLoad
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
        '@container relative aspect-[2/3] overflow-hidden rounded-md bg-sunken',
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
          lang="pt-BR"
          className="cover-title absolute inset-0 line-clamp-3 text-fg font-stretch-condensed"
          style={coverWordStyle(title)}
        >
          {title}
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
  after,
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
  /** What follows the facts on their line: the Cartaz's Painel (#1407). */
  after?: ReactNode
}) {
  return (
    <div className="flex flex-col items-start gap-2">
      <div className="flex max-w-full flex-wrap items-baseline gap-x-2">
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
        {after}
      </div>
      {note && <HandNote>{note}</HandNote>}
      <AddedNotes added={added.filter((words) => !echoes(words, items))} />
    </div>
  )
}

/** What she added since, as quiet lines, never chips (#1352): an
 * acrescentar is her words, and a chip reads as a filter that is on. The
 * last shows; the earlier ones fold behind "pedido anterior" (#1092),
 * after it, so the request reads as it is now. One the label already says
 * (the duration it set) is left out by the caller. `folded`: all of them
 * behind the fold, under the Cartaz's redo notice (#1407). */
export function AddedNotes({
  added,
  folded = false,
}: {
  added: readonly string[]
  folded?: boolean
}) {
  const last = added.at(-1)
  if (last === undefined) return null
  const earlier = folded ? added : added.slice(0, -1)
  return (
    <>
      {!folded && <Annotation words={last} />}
      {earlier.length > 0 && (
        <details className="max-w-full">
          <summary className="flex min-h-touch cursor-pointer list-none items-center text-caption font-semibold text-fg underline underline-offset-2 [&::-webkit-details-marker]:hidden">
            {EARLIER_ADDITIONS}
          </summary>
          <div className="flex flex-col items-start gap-2 pb-2">
            {earlier.map((words) => (
              <Annotation key={words} words={words} />
            ))}
          </div>
        </details>
      )}
    </>
  )
}

function Annotation({ words }: { words: string }) {
  return (
    <p className="text-caption text-pretty text-fg-2">{ANNOTATION(words)}</p>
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
