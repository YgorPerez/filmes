import { useEffect, useRef, useState, type ReactNode } from 'react'
import { CARD_MENU, importedFrom } from '@filmes/finder/card-menu-words'
import { cardActions } from '@filmes/finder/home'
import { NEW_LIST } from '@filmes/finder/new-list-words'
import type { SeenMark } from '@filmes/finder/title-card'
import { Button } from './button'
import { buttonClass, CARD_ACTION } from './button-class'
import type { CardMenuMarks, CardOptionsProps, MarkAnswer } from './card-menu'
import type { HomeFilm } from './finder-home'
import { Icon, PlayIcon } from './icons'
import { NewListForm } from './new-list-form'
import { StarScale } from './star-scale'

const settle = (answer: MarkAnswer, close: () => void) =>
  void answer.then((then) => then && close())

/** What the sheet of a card holds (`card-menu.tsx`), loaded as it opens. */
export function CardOptions({
  href,
  film,
  row,
  playHref,
  marks,
  actions: own,
  close,
}: CardOptionsProps) {
  const actions = cardActions(film, row)
  const [listing, setListing] = useState(false)
  if (listing && marks?.onNewList)
    return (
      <NewList
        film={film}
        create={marks.onNewList}
        back={() => setListing(false)}
        close={close}
      />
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
      {marks && (
        <Marks
          film={film}
          marks={marks}
          close={close}
          newList={() => setListing(true)}
        />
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

/** The form of a new Lista, in the place of the options. */
function NewList({
  film,
  create,
  back,
  close,
}: {
  film: HomeFilm
  create: NonNullable<CardMenuMarks['onNewList']>
  back: () => void
  close: () => void
}) {
  const field = useRef<HTMLInputElement>(null)
  const [state, setState] = useState<'idle' | 'busy' | 'failed'>('idle')
  useEffect(() => field.current?.focus(), [])
  const send = async (title: string) => {
    setState('busy')
    const answer = await create(title)
    if (answer === 'failed') return setState('failed')
    back()
    if (answer) close()
  }
  return (
    <div className="flex flex-col gap-3">
      <h3 className="text-title-s text-fg">{NEW_LIST.title}</h3>
      <NewListForm
        field={field}
        hint={NEW_LIST.starts(film.title)}
        busy={state === 'busy'}
        failed={state === 'failed'}
        send={(_, title) => void send(title)}
      />
      <Button type="button" variant="quiet" onClick={back}>
        {NEW_LIST.back}
      </Button>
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
