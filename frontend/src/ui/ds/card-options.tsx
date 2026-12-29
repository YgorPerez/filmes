import { SheetFrame, sheetClass } from '../shadcn/sheet-frame'
import { useDragClose, usePlacedModal } from './sheet-behaviour'
import { Sheet } from './sheet'
import { useId, useEffect, useState, type ReactNode } from 'react'
import { CARD_MENU, importedFrom } from '@filmes/finder/card-menu-words'
import { cardActions } from '@filmes/finder/home'
import { NEW_LIST } from '@filmes/finder/new-list-words'
import type { SeenMark } from '@filmes/finder/title-card'
import { Button } from './button'
import { buttonClass, CARD_ACTION } from './button-class'
import type { CardMenuMarks, CardOptionsProps, MarkAnswer } from './card-menu'
import type { HomeFilm } from './finder-home'
import { Icon, PlayIcon } from './icons'
import type { CardNewListProps } from './card-new-list'
import { onDemand } from './on-demand'
import { StarScale } from './star-scale'

const settle = (answer: MarkAnswer, close: () => void) =>
  void answer.then((then) => then && close())

/** The form of a new Lista: its fields are in the files of other screens, so the options never wait for them (#4693). */
const newList = onDemand<CardNewListProps>(
  async () => (await import('./card-new-list')).CardNewList,
)

/** What the sheet of a card holds (`card-menu.tsx`), loaded as it opens. */
export function CardOptions({
  href,
  film,
  row,
  playHref,
  marks,
  actions: own,
  episodes,
  close,
}: CardOptionsProps) {
  const actions = cardActions(film, row)
  const [listing, setListing] = useState(false)
  const create = marks?.onNewList
  useEffect(() => {
    // The press loads it again, and shows there why it failed.
    if (create) void newList.preload().catch(() => {})
  }, [create])
  // At once when the form is in, so its field takes the focus in the press itself: a phone opens the keyboard only then.
  const startList = () => {
    const start = () => setListing(true)
    if (newList.isLoaded()) start()
    // The failure is thrown again where the form is drawn.
    else void newList.preload().then(start, start)
  }
  if (listing && create)
    return newList.draw(
      true,
      { film, create, back: () => setListing(false), close },
      null,
    )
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
      {episodes?.(close)}
      {marks && (
        <Marks film={film} marks={marks} close={close} newList={startList} />
      )}
      <div className="flex flex-col gap-3">
        <a data-reload className={CARD_ACTION} href={href}>
          {actions.details}
        </a>
        {film.airing?.simkl && (
          <a className={CARD_ACTION} href={film.airing.simkl}>
            Simkl
          </a>
        )}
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
  newList,
}: {
  film: HomeFilm
  marks: CardMenuMarks
  close: () => void
  newList: () => void
}) {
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
        centred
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
      {marks.onNewList && (
        <Button
          type="button"
          variant="secondary"
          className="min-h-12"
          onClick={newList}
        >
          {NEW_LIST.fromCard}
        </Button>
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

// Load the dialog with its actions, even for a replayed click that never
// reached the trigger. Keep the mounted form between openings.
type CardDialogProps = CardOptionsProps & {
  open: boolean
  title: string
  action: ReactNode
}

export function CardDialog(props: CardDialogProps) {
  const { open, title, action, ...options } = props
  const body = (
    <div className="flex flex-col gap-3">
      <CardOptions {...options} />
    </div>
  )
  if (
    typeof HTMLDialogElement === 'undefined' ||
    typeof HTMLDialogElement.prototype.showModal !== 'function'
  )
    return (
      <Sheet open={open} title={title} action={action} onClose={options.close}>
        {body}
      </Sheet>
    )
  return (
    <NativeCardDialog
      open={open}
      title={title}
      action={action}
      close={options.close}
    >
      {body}
    </NativeCardDialog>
  )
}

function NativeCardDialog({
  open,
  title,
  action,
  close,
  children,
}: Pick<CardDialogProps, 'open' | 'title' | 'action' | 'close'> & {
  children: ReactNode
}) {
  const heading = useId()
  const { ref, place } = usePlacedModal(open)
  const drag = useDragClose(ref, close)
  return (
    <dialog
      ref={place}
      data-slot="sheet-content"
      data-size="auto"
      className={sheetClass('auto')}
      tabIndex={-1}
      aria-labelledby={heading}
      onCancel={(event) => {
        event.preventDefault()
        event.stopPropagation()
        close()
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) close()
      }}
    >
      <SheetFrame
        heading={heading}
        title={title}
        action={action}
        drag={drag}
        onClose={close}
      >
        {children}
      </SheetFrame>
    </dialog>
  )
}
