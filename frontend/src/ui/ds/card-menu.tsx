import { useRef, useState, type ReactNode } from 'react'
import { CARD_MENU, importedFrom } from '@filmes/finder/card-menu-words'
import { cardActions } from '@filmes/finder/home'
import type { SeenMark } from '@filmes/finder/title-card'
import { Button } from './button'
import { buttonClass, MENU_ROW } from './button-class'
import type { HomeFilm } from './finder-home'
import { Icon, PlayIcon } from './icons'
import { cx } from './cx'
import { HOLDABLE, useLongPress } from './long-press'
import { preloadSheet, Sheet } from './sheet'
import { StarScale } from './star-scale'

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
  /** Takes back what she has just said; none while there is nothing. */
  onUndo?: () => MarkAnswer
  /** Why the last one changed nothing. */
  notice?: string | null
}

type CardMenuProps = {
  film: HomeFilm
  row: string
  /** The film's page. */
  href: string
  playHref?: string
  label?: string
  marks?: CardMenuMarks
  /** The row's own actions, after the film's. */
  actions?: (close: () => void) => ReactNode
  /** The card, a link. */
  children: ReactNode
}

/** An action of the row, under the marks. */
export const CARD_ACTION = cx(MENU_ROW, 'min-h-12 bg-transparent')

export function CardMenu({ label, children, ...menu }: CardMenuProps) {
  const [open, setOpen] = useState(false)
  const dots = useRef<HTMLButtonElement>(null)
  const show = () => {
    // The sheet gives the focus back to what had it: always the ⋯.
    dots.current?.focus({ preventScroll: true })
    setOpen(true)
  }
  const close = () => setOpen(false)
  const { film } = menu
  return (
    <div className="relative min-w-0">
      <div className={HOLDABLE} {...useLongPress(show)}>
        {children}
      </div>
      {/* Over the card, which is a link: a poster's room, then the ⋯ as tall as the caption, clear of the picture. Its
          dots end where the poster does, and the target runs on into the gap before the next card. */}
      <div className="pointer-events-none absolute inset-0 flex flex-col items-end">
        <span className="aspect-[2/3] w-full shrink-0" />
        <button
          ref={dots}
          type="button"
          aria-label={label ?? CARD_MENU.options(film.title)}
          aria-haspopup="dialog"
          aria-expanded={open}
          onPointerDown={() => void preloadSheet()}
          onClick={show}
          className="group pointer-events-auto -mr-3 flex min-h-11 w-11 flex-1 cursor-pointer justify-center rounded-sm pt-1.5 pl-1.5 text-fg-2 hover:text-fg focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-ink"
        >
          <Icon name="more" size={20} />
        </button>
      </div>
      <Sheet
        open={open}
        onClose={close}
        title={film.title}
        action={<Undo marks={menu.marks} close={close} />}
      >
        <Options {...menu} close={close} />
      </Sheet>
    </div>
  )
}

const settle = (answer: MarkAnswer, close: () => void) =>
  void answer.then((then) => then && close())

type Closes = { close: () => void }

/** In the header, so it comes and goes without moving what is under her
 * finger. */
function Undo({ marks, close }: Closes & { marks?: CardMenuMarks }) {
  const undo = marks?.onUndo
  if (!undo) return null
  return (
    <Button
      type="button"
      variant="quiet"
      onClick={() => settle(undo(), close)}
    >
      {CARD_MENU.undo}
    </Button>
  )
}

function Options({
  href,
  film,
  row,
  playHref,
  marks,
  actions: own,
  close,
}: Omit<CardMenuProps, 'label' | 'children'> & Closes) {
  const actions = cardActions(film, row)
  return (
    <div className="flex flex-col gap-3">
      {actions.play && playHref && (
        <a
          data-reload
          className={buttonClass({ variant: 'primary', size: 'lg' })}
          href={playHref}
        >
          <PlayIcon />
          {actions.play}
        </a>
      )}
      {marks && <Marks film={film} marks={marks} close={close} />}
      <div className="-mx-3 flex flex-col">
        <a data-reload className={CARD_ACTION} href={href}>
          {actions.details}
        </a>
        {own?.(close)}
      </div>
    </div>
  )
}

/** Já vi, her stars and Minha lista: each answers in place. */
function Marks({
  film,
  marks,
  close,
}: Closes & { film: HomeFilm; marks: CardMenuMarks }) {
  const mark: SeenMark | null = film.seen ?? null
  const service = importedFrom(film.watchlist)
  const [busy, setBusy] = useState(false)
  // One at a time: the second would answer for what the first has not said.
  const say = (send: () => MarkAnswer) => {
    if (busy) return
    setBusy(true)
    settle(
      send().finally(() => setBusy(false)),
      close,
    )
  }
  return (
    <div className="flex flex-col gap-3" aria-busy={busy}>
      <Toggle on={mark !== null} onPress={() => say(marks.onSeen)}>
        {CARD_MENU.seen}
      </Toggle>
      <StarScale
        label={CARD_MENU.stars}
        value={typeof mark === 'number' ? mark : null}
        onRate={(rating) => say(() => marks.onRate(rating))}
      />
      {service ? (
        <p className="flex flex-col py-1">
          <span className="text-control-m text-fg">
            {CARD_MENU.onImported(service)}
          </span>
          <span className="text-caption text-fg-2">
            {CARD_MENU.removeAt(service)}
          </span>
        </p>
      ) : (
        <Toggle on={film.watchlist != null} onPress={() => say(marks.onList)}>
          {CARD_MENU.list}
        </Toggle>
      )}
      <p role="status" className="text-body-m text-fg empty:hidden">
        {marks.notice}
      </p>
    </div>
  )
}

function Toggle({
  on,
  onPress,
  children,
}: {
  on: boolean
  onPress: () => void
  children: ReactNode
}) {
  return (
    <Button
      type="button"
      aria-pressed={on}
      onClick={onPress}
      variant="choice"
      className="min-h-12"
    >
      {on && <Icon name="check" size={18} />}
      {children}
    </Button>
  )
}
