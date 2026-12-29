import { titleLine } from '@filmes/finder/title-card'
import { useRef, useState, type ReactNode, type RefObject } from 'react'
import { CARD_MENU } from '@filmes/finder/card-menu-words'
import { Button } from './button'
import type { HomeFilm } from './finder-home'
import { Icon } from './icons'
import { HOLDABLE, useLongPress } from './long-press'
import { onDemand } from './on-demand'
import { onReach } from './popover-shared'
import { preloadSheet, Sheet } from './sheet'

// A card and its menu (#2940, #2968; DESIGN.md, Card do Finder e menu de opções): the ⋯ beside the title and a finger
// held on the card open one sheet, named by the film. It plays, marks Já vi, rates and lists without leaving the page,
// then gives the row's own actions.

/** `close` when the answer is on the page behind the sheet (an edit kept
 * on this device shows in its panel). */
export type MarkAnswer = Promise<'close' | void>

/** What she says of the film in the sheet; none for who has no account.
 * The film the card draws brings her Já vi and her list. */
export type CardMenuMarks = {
  onSeen: () => MarkAnswer
  onRate: (rating: number) => MarkAnswer
  onList: () => MarkAnswer
  /** Puts the film in a new Lista of hers (#2986); none where she has no
   * Listas. `failed` keeps the form as she left it. */
  onNewList?: (title: string) => Promise<'close' | 'failed' | void>
  /** Takes back what she has just said; none while there is nothing. */
  onUndo?: () => MarkAnswer
  /** Why the last one changed nothing. */
  notice?: string | null
}

export type CardMenuProps = {
  film: HomeFilm
  row: string
  /** The film's page. */
  href: string
  playHref?: string
  label?: string
  marks?: CardMenuMarks
  /** Hears the sheet open and close. */
  onOpenChange?: (open: boolean) => void
  /** Tracking the current episode, beside the action to play it. */
  episodes?: (close: () => void) => ReactNode
  /** The row's own actions, after the film's. */
  actions?: (close: () => void) => ReactNode
  /** The card, a link. */
  children: ReactNode
}

export type CardOptionsProps = Omit<
  CardMenuProps,
  'label' | 'children' | 'onOpenChange'
> & {
  close: () => void
}

/** What the sheet holds, with the stars' scale: a page of posters draws no
 * sheet until one opens. */
const options = onDemand<CardOptionsProps>(
  async () => (await import('./card-options')).CardOptions,
)

/** The sheet and what it holds, as she reaches the ⋯ (#4693). */
const preload = async () => {
  await Promise.all([preloadSheet(), options.preload()])
}

function Options(props: CardOptionsProps) {
  const [now] = useState(options.isLoaded)
  return options.draw(now, props, null)
}

/** What a ⋯ opens, a card's or an episode's (#2977): named by the title it
 * is of, its actions one under the other. A choice's rows come in one too. */
export function OptionsSheet({
  children,
  ...sheet
}: {
  open: boolean
  onClose: () => void
  title: string
  action?: ReactNode
  /** Takes the focus as it opens: the row she is at. */
  initialFocus?: RefObject<HTMLElement | null>
  children: ReactNode
}) {
  return (
    <Sheet {...sheet}>
      <div className="flex flex-col gap-3">{children}</div>
    </Sheet>
  )
}

function useCardMenu(onOpenChange: CardMenuProps['onOpenChange']) {
  const [open, setOpen] = useState(false)
  const dots = useRef<HTMLButtonElement>(null)
  const turn = (next: boolean) => {
    setOpen(next)
    onOpenChange?.(next)
  }
  const show = () => {
    // The sheet gives the focus back to what had it: always the ⋯.
    dots.current?.focus({ preventScroll: true })
    turn(true)
  }
  const context = (target: EventTarget) => {
    if (target instanceof Element)
      target.closest('a')?.focus({ preventScroll: true })
    turn(true)
  }
  const close = () => turn(false)
  return { open, dots, show, context, close }
}

export function CardMenu({
  label,
  children,
  onOpenChange,
  ...menu
}: CardMenuProps) {
  const { open, dots, show, context, close } = useCardMenu(onOpenChange)
  const { film } = menu
  return (
    <div className="relative min-w-0">
      <div
        className={HOLDABLE}
        {...useLongPress(show, menu.row === 'continuar' ? context : undefined)}
      >
        {children}
      </div>
      {/* Over the card, which is a link: a poster's room, then the ⋯ as tall as the caption, clear of the picture. Its
          dots end where the poster does, and the target runs on into the gap before the next card. */}
      <div
        data-card-menu=""
        className="pointer-events-none absolute inset-0 flex flex-col items-end"
      >
        <span
          className={
            menu.row === 'continuar'
              ? 'aspect-video w-full shrink-0'
              : 'aspect-[2/3] w-full shrink-0'
          }
        />
        <button
          ref={dots}
          type="button"
          aria-label={label ?? CARD_MENU.options(film.title)}
          aria-haspopup="dialog"
          aria-expanded={open}
          {...onReach(preload)}
          onClick={show}
          className="group pointer-events-auto -mr-3 flex min-h-11 w-11 flex-1 cursor-pointer justify-center rounded-sm pt-1.5 pl-1.5 text-fg-2 hover:text-fg focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-ink"
        >
          <Icon name="more" size={20} />
        </button>
      </div>
      <OptionsSheet
        open={open}
        onClose={close}
        title={titleLine(film)}
        action={<Undo marks={menu.marks} close={close} />}
      >
        <Options {...menu} close={close} />
      </OptionsSheet>
    </div>
  )
}

/** In the header, so it comes and goes without moving what is under her
 * finger. */
function Undo({ marks, close }: { marks?: CardMenuMarks; close: () => void }) {
  const undo = marks?.onUndo
  if (!undo) return null
  return (
    <Button
      type="button"
      variant="quiet"
      onClick={() => void undo().then((then) => then && close())}
    >
      {CARD_MENU.undo}
    </Button>
  )
}
