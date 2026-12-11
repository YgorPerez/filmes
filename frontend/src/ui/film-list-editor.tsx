import type { FilmListJson } from '@filmes/engine'
import {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent,
} from 'react'
import {
  dropped,
  LIST_ACTIONS,
  MY_LISTS,
  moved,
  publicListPath,
  type EditorItem,
  type ListDone,
  type ListRefusal,
} from '#/content/list-form'
import type { SearchAnswer } from '#/platform/catalog-search'
import { useHydrated } from './kit/fetch-form'
import { TextArea, TextField } from './ds/field'
import { Notice } from './ds/notice'
import { Panel } from './ds/panel'
import { Poster } from './ds/poster'
import { KitIcon as Icon } from './kit/icon'
import { Icon as DsIcon } from './ds/icons'
import { useBeforeUnload } from './kit/leave-guard'
import { Option, OptionHint } from './kit/option'
import { Screen } from './ds/screen'
import { Button } from './ds/button'
import { buttonClass } from './ds/button-class'
import { VirtualGrid, type GridColumns } from './kit/virtual-grid'
import { FILM_LIST, LIST_EDITOR, MY_LISTS_COPY } from './film-list.copy'
import { SessionFilmLookup } from './film-lookup'

// Her Lista's editor (#596, map #459), at `/listas/<id>`: the title, the
// description, numbered or not, public or private, and the films in her
// order, each with her note. The whole Lista is one plain form that
// `/lista/salvar` saves as it stands (`listEdit`).
//
// With the JavaScript, the order changes in place: a film is dragged by its
// handle with a finger or the mouse (pointer events: touch never fires the
// HTML5 drag and drop, #925), or
// moved by its arrows, which the keyboard reaches and which keep the focus
// on the film moved; "Tirar" takes it out, and the Catálogo search puts a
// film at the end; a line read aloud says each change, and nothing is
// saved until "Salvar". Before the JavaScript, each arrow and "Tirar" is a
// submit of the whole form, which the server saves with the move, and the
// search's button sends the form too, coming back with the results.
//
// A Lista holds up to 500 films, so with the JavaScript only the rows near
// the screen are on the page (#896, map #887). Nothing the form sends lives
// in a row: the films and the notes are in the state, and the form posts
// them from hidden fields, so a note typed in a row scrolled away is kept
// and saved. A drag near the top or the bottom of the window scrolls it,
// and the rows that come into view take the drop. While there are changes
// not saved, Salvar and the warning stay at the bottom of the screen
// (#925), so a long Lista is not left unsaved.

const itemsOf = (list: FilmListJson): EditorItem[] =>
  list.items.map((i) => ({
    film: i.film,
    title: i.title,
    year: i.year,
    note: i.note ?? '',
  }))

const nameOf = (item: EditorItem) =>
  item.year === null ? item.title : `${item.title} (${item.year})`

/** One film a row: the list is a plain column. */
const ONE_COLUMN: GridColumns = [{ from: 0, count: 1 }]

/** A row's height before it is measured: one line on a wide screen, the
 * title, the note and the buttons on a phone. */
const ROW_HEIGHT = 120

/** How close to the window's edge a drag scrolls it, and by how much each
 * frame, in px. */
const EDGE = 80
const STEP = 8

/** Where the dragged film goes for a pointer at `y`: past every other film
 * whose middle is above it. Only the rows near the screen are on the page,
 * and every film before the first of them is above. */
function placeAt(dragged: number, y: number) {
  const rows = [
    ...document.querySelectorAll<HTMLElement>('[data-list-index]'),
  ].map((row) => ({ row, index: Number(row.dataset.listIndex) }))
  if (rows.length === 0) return dragged
  const first = Math.min(...rows.map((r) => r.index))
  const before = first - (dragged < first ? 1 : 0)
  return (
    before +
    rows.filter(({ row, index }) => {
      if (index === dragged) return false
      const box = row.getBoundingClientRect()
      return box.top + box.height / 2 < y
    }).length
  )
}

/** While a film is dragged by the pointer, its moves place it, a pointer
 * near the window's top or bottom scrolls it for the rows past the screen
 * to come in, and lifting the finger (or the mouse button) ends the drag.
 * The listeners are on the window: the row may leave the page on the way. */
function usePointerDrag(
  dragging: boolean,
  over: (y: number) => void,
  end: () => void,
) {
  const onOver = useEffectEvent(over)
  const onEnd = useEffectEvent(end)
  useEffect(() => {
    if (!dragging) return
    let y: number | null = null
    let frame = 0
    const scroll = () => {
      if (y !== null) {
        const by = y < EDGE ? -STEP : y > window.innerHeight - EDGE ? STEP : 0
        if (by !== 0) {
          window.scrollBy(0, by)
          onOver(y)
        }
      }
      frame = requestAnimationFrame(scroll)
    }
    frame = requestAnimationFrame(scroll)
    const move = (e: globalThis.PointerEvent) => {
      e.preventDefault()
      y = e.clientY
      onOver(e.clientY)
    }
    const up = () => onEnd()
    window.addEventListener('pointermove', move, { passive: false })
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
    }
  }, [dragging])
}

/** The id of a row's button, to give it the focus back after a move. */
const buttonId = (film: string, what: 'up' | 'down' | 'remove') =>
  `lista-${what}-${film}`

type EditorProps = {
  list: FilmListJson
  /** Each film's poster, or null (#1044); a film put in by the search has
   * none until the page loads again. */
  covers?: Readonly<Record<string, string | null>>
  /** The Catálogo search the page came back with (`?buscar=`). */
  search: SearchAnswer | null
  done?: ListDone
  refusal?: ListRefusal
  /** Whether there are changes not saved, for the route's leave question
   * (#968). */
  onUnsaved?: (unsaved: boolean) => void
}

/** The editor of `list`: a save that comes back with the Lista changed
 * starts it again from what the server has. */
export function FilmListEditor({ list, ...props }: EditorProps) {
  const revision = `${list.id}:${list.editedOn}:${list.items.map((i) => `${i.film}=${i.note ?? ''}`).join('|')}`
  return <Editor key={revision} initial={list} {...props} />
}

/** The Catálogo search's field, which is not part of the Lista. */
const SEARCH_FIELD = 'buscar'

function Editor({
  initial,
  covers = {},
  search,
  done,
  refusal,
  onUnsaved,
}: Omit<EditorProps, 'list'> & { initial: FilmListJson }) {
  const text = LIST_EDITOR
  const live = useHydrated()
  const list = initial
  const [items, setItems] = useState(() => itemsOf(initial))
  const [ranked, setRanked] = useState(initial.ranked)
  const [dirty, setDirty] = useState(false)
  // Leaving with changes not saved asks first (#968); the page's own posts
  // (Salvar, Excluir) do not.
  const sent = useRef(false)
  useBeforeUnload(dirty, sent)
  const markDirty = () => {
    setDirty(true)
    onUnsaved?.(true)
  }
  const [said, say] = useState('')
  // The film dragged, by its id (its row may leave the page on the way),
  // and where it was when the drag started.
  const [dragged, setDragged] = useState<string | null>(null)
  const dragFrom = useRef(0)
  // Where the focus goes once a move or "Tirar" is on screen: after the
  // render that shows it, and once.
  const focusAfter = useRef<(() => HTMLElement | null) | null>(null)
  useLayoutEffect(() => {
    const target = focusAfter.current?.()
    focusAfter.current = null
    target?.focus()
    target?.scrollIntoView?.({ block: 'nearest' })
  })

  const change = (next: EditorItem[]) => {
    setItems(next)
    markDirty()
  }

  /** Moves the film at `index` and keeps the focus on it: on the same
   * arrow, or on the other one when it reached the end. */
  const move = (index: number, by: -1 | 1) => {
    const item = items[index]
    if (!item) return
    const next = moved(items, index, by)
    const place = next.indexOf(item)
    const atEnd = by === -1 ? place === 0 : place === next.length - 1
    const way = by === -1 ? 'up' : 'down'
    focusAfter.current = () =>
      document.getElementById(
        buttonId(item.film, atEnd ? (way === 'up' ? 'down' : 'up') : way),
      )
    change(next)
    say(text.films.moved(nameOf(item), place + 1, next.length))
  }

  const remove = (index: number) => {
    const item = items[index]
    if (!item) return
    const next = items.filter((_, i) => i !== index)
    // The focus goes to the film in its place, or to the search.
    const neighbour = next[Math.min(index, next.length - 1)]
    focusAfter.current = () =>
      neighbour
        ? document.getElementById(buttonId(neighbour.film, 'remove'))
        : document.querySelector<HTMLInputElement>('input[name=buscar]')
    change(next)
    say(text.films.removed(nameOf(item)))
  }

  const add = ({ id, label }: { id: string; label: string }) => {
    if (items.some((i) => i.film === id)) {
      say(text.films.already(label))
      return
    }
    change([...items, { film: id, title: label, year: null, note: '' }])
    say(text.films.added(label))
  }

  /** The pointer at `y` while a film is dragged: it moves to its place. */
  const dragOver = (y: number) => {
    const from = items.findIndex((i) => i.film === dragged)
    if (from < 0) return
    const to = placeAt(from, y)
    if (to === from) return
    change(dropped(items, from, to))
  }

  /** The drag is over: the move is said once, and the focus stays on the
   * film, on its arrows as after a move by them. */
  const dragEnd = () => {
    const place = items.findIndex((i) => i.film === dragged)
    setDragged(null)
    const item = items[place]
    if (!item || place === dragFrom.current) return
    focusAfter.current = () =>
      document.getElementById(buttonId(item.film, place === 0 ? 'down' : 'up'))
    say(text.films.moved(nameOf(item), place + 1, items.length))
  }

  usePointerDrag(dragged !== null, dragOver, dragEnd)

  return (
    <Screen
      title={text.title}
      back={{ href: MY_LISTS, label: text.back }}
      actions={
        <a
          href={publicListPath(list.owner, list.id)}
          className={buttonClass({ variant: 'secondary' })}
        >
          {text.see}
        </a>
      }
    >
      {refusal ? (
        <Notice tone="alert">{MY_LISTS_COPY.refusals[refusal]}</Notice>
      ) : (
        done && <Notice tone="ok">{MY_LISTS_COPY.done[done]}</Notice>
      )}
      <form
        method="post"
        action={LIST_ACTIONS.save}
        className="flex flex-col gap-6"
        onSubmit={() => {
          sent.current = true
          onUnsaved?.(false)
        }}
        onChange={(event) => {
          // Typing a search changes nothing of the Lista.
          if (
            !(
              event.target instanceof HTMLInputElement &&
              event.target.name === SEARCH_FIELD
            )
          )
            markDirty()
        }}
      >
        {/* Enter in a field: the form's first button, which saves, or
            searches when the search field holds new text. */}
        <button type="submit" name="tecla" value="enter" hidden>
          {text.save}
        </button>
        <input type="hidden" name="id" value={list.id} />
        <Panel id="sobre-titulo" title={text.about}>
          <Details list={list} ranked={ranked} onRanked={setRanked} />
        </Panel>
        {/* Above the rows (#1458): with 50 films, a search after them was a
            long scroll away. A film put in goes to the end, as before. */}
        <div id="adicionar" className="scroll-mt-4">
          <Panel id="adicionar-titulo" title={text.add.title}>
            <SessionFilmLookup
              name={SEARCH_FIELD}
              label={text.add.label}
              answer={search}
              onPick={add}
              pickAs={{ text: text.add.pick, label: text.add.pickLabel }}
            />
          </Panel>
        </div>
        <div id="filmes" className="scroll-mt-4">
          <Panel
            id="filmes-titulo"
            title={text.films.title}
            aside={items.length > 0 ? FILM_LIST.films(items.length) : undefined}
            lead={live && items.length > 1 ? text.films.lead : undefined}
          >
            {items.length === 0 ? (
              <p className="text-body-m text-fg-2">{text.films.empty}</p>
            ) : (
              <VirtualGrid
                ordered
                items={items}
                keyOf={(item) => item.film}
                label={text.films.title}
                columns={ONE_COLUMN}
                estimateRow={ROW_HEIGHT}
                className="flex flex-col"
                renderItem={(item, index) => (
                  <Row
                    item={item}
                    poster={covers[item.film] ?? null}
                    index={index}
                    count={items.length}
                    ranked={ranked}
                    live={live}
                    dragging={dragged === item.film}
                    onNote={(note) =>
                      change(
                        items.map((i, n) => (n === index ? { ...i, note } : i)),
                      )
                    }
                    onMove={(by) => move(index, by)}
                    onRemove={() => remove(index)}
                    onDragStart={() => {
                      dragFrom.current = index
                      setDragged(item.film)
                    }}
                  />
                )}
              />
            )}
            {/* What the form saves, from the state: a row off the page has
              no fields. Before the JavaScript, each row has its own. */}
            {live &&
              items.map((item) => (
                <span key={item.film} hidden>
                  <input type="hidden" name="filme" value={item.film} />
                  <input type="hidden" name="nota" value={item.note} />
                </span>
              ))}
            <p aria-live="polite" className="sr-only">
              {said}
            </p>
          </Panel>
        </div>
        <SaveBar dirty={dirty} />
      </form>
      <details className="flex flex-col gap-3 border-t border-line pt-6 font-ui">
        {/* Deletes the Lista: the danger outline and its bin, never a
            neutral link (#1366). */}
        <summary
          className={buttonClass({
            variant: 'danger',
            className:
              'self-start list-none [&::-webkit-details-marker]:hidden',
          })}
        >
          <DsIcon name="trash" size={20} />
          {text.remove.summary}
        </summary>
        <form
          method="post"
          action={LIST_ACTIONS.remove}
          onSubmit={() => {
            sent.current = true
            onUnsaved?.(false)
          }}
          className="flex flex-col items-start gap-3 pt-3"
        >
          <p className="text-body-m text-fg-2">{text.remove.lead}</p>
          <input type="hidden" name="id" value={list.id} />
          <Button type="submit" variant="danger" icon="trash">
            {text.remove.confirm}
          </Button>
        </form>
      </details>
    </Screen>
  )
}

/** Salvar: while there are changes not saved, a bar at the bottom of the
 * screen with the warning (#925); once saved, a plain button at the end. */
function SaveBar({ dirty }: { dirty: boolean }) {
  const text = LIST_EDITOR
  return (
    <div
      data-action-bar={dirty ? '' : undefined}
      className={
        dirty
          ? 'sticky bottom-0 z-10 flex flex-wrap items-center gap-3 rounded-t-md border-x border-t border-line bg-raised px-4 pt-2 pb-bar-safe font-ui'
          : 'flex flex-wrap items-center gap-3 font-ui'
      }
    >
      <Button type="submit">{text.save}</Button>
      {dirty && (
        <span role="status" className="text-caption text-fg-2">
          {text.unsaved}
        </span>
      )}
    </div>
  )
}

type DetailsProps = {
  list: FilmListJson
  ranked: boolean
  onRanked: (ranked: boolean) => void
}

/** The title, the description, numbered and who sees it. */
function Details({ list, ranked, onRanked }: DetailsProps) {
  const { fields } = LIST_EDITOR
  return (
    <div className="flex flex-col gap-5">
      <TextField
        label={fields.title}
        name="titulo"
        required
        maxLength={100}
        defaultValue={list.title}
        autoComplete="off"
      />
      <TextArea
        label={fields.description}
        hint={fields.descriptionHint}
        name="descricao"
        rows={3}
        defaultValue={list.description ?? ''}
      />
      <div className="flex flex-col gap-1">
        <div className="self-start">
          <Option name="numerada" checked={ranked} onChange={onRanked}>
            {fields.ranked}
          </Option>
        </div>
        <p className="text-caption text-fg-2">{fields.rankedHint}</p>
      </div>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-control-s">{fields.visibility}</legend>
        <Option
          type="radio"
          shape="row"
          name="visibilidade"
          value="publica"
          defaultChecked={list.visibility === 'public'}
        >
          <span className="flex flex-col">
            <span>{fields.public}</span>
            <OptionHint>{fields.publicHint}</OptionHint>
          </span>
        </Option>
        <Option
          type="radio"
          shape="row"
          name="visibilidade"
          value="privada"
          defaultChecked={list.visibility === 'private'}
        >
          <span className="flex flex-col">
            <span>{fields.private}</span>
            <OptionHint>{fields.privateHint}</OptionHint>
          </span>
        </Option>
      </fieldset>
    </div>
  )
}

const ARROW = `${buttonClass({ variant: 'secondary' })} min-w-11 px-3`

/** A film of the Lista: its place when numbered, a small poster, the
 * title, her note, and the arrows and "Tirar". With the JavaScript, an
 * empty note is a "+ comentário" button until she opens it (#1044): five empty
 * boxes were 1 000 px of nothing. On a phone the row is three lines (the
 * title, the note, the buttons); from `sm` up it is one (#1107), the
 * handle, the place and the title on the left and "+ comentário" and the
 * buttons on the right, and a note she wrote goes under it, whole width:
 * at 100 px a row, 50 films were 5 000 px. */
function Row({
  item,
  poster,
  index,
  count,
  ranked,
  live,
  dragging,
  onNote,
  onMove,
  onRemove,
  onDragStart,
}: {
  item: EditorItem
  poster: string | null
  index: number
  count: number
  ranked: boolean
  live: boolean
  dragging: boolean
  onNote: (note: string) => void
  onMove: (by: -1 | 1) => void
  onRemove: () => void
  onDragStart: () => void
}) {
  const { films } = LIST_EDITOR
  const name = nameOf(item)
  // Opened by "+ comentário": the box takes the focus as it shows.
  const [noting, setNoting] = useState(false)
  const noteBox = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (noting) noteBox.current?.querySelector('textarea')?.focus()
  }, [noting])
  const folded = live && !noting && item.note === ''
  /** In place with the JavaScript; a submit of the form before it. */
  const inPlace = (act: () => void) =>
    live
      ? (e: { preventDefault: () => void }) => {
          e.preventDefault()
          act()
        }
      : undefined
  const grab = (e: PointerEvent) => {
    // The main button of a mouse; a finger or a pen always.
    if (e.pointerType === 'mouse' && e.button !== 0) return
    e.preventDefault()
    onDragStart()
  }
  return (
    <div
      data-list-index={index}
      className={`flex flex-col gap-2 border-t border-line py-4 first:border-t-0 sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-3 sm:py-2 ${dragging ? 'bg-sunken' : ''}`}
    >
      {!live && <input type="hidden" name="filme" value={item.film} />}
      <div className="flex items-start gap-2 sm:min-w-0 sm:flex-1 sm:items-center">
        {live && (
          <span
            aria-hidden="true"
            data-drag-handle=""
            onPointerDown={grab}
            className="grid min-h-11 min-w-11 cursor-grab touch-none place-items-center text-fg-2 select-none"
          >
            <Icon name="grip" className="size-[18px]" />
          </span>
        )}
        {/* At 40px a title set on the box would clip ("O Far de"): without
            a cover, the box stays plain, and the heading names the film. */}
        <Poster
          src={poster}
          title={poster ? item.title : ''}
          sizes="40px"
          className="w-10 shrink-0 rounded-sm sm:w-8"
        />
        <h3 className="flex min-w-0 flex-1 gap-2 self-center text-title-s text-balance">
          {ranked && (
            <span className="text-fg-2 tabular-nums">{index + 1}º</span>
          )}
          <span className="min-w-0 break-words">{name}</span>
        </h3>
      </div>
      {folded ? (
        <button
          type="button"
          aria-label={films.addNoteLabel(name)}
          onClick={() => setNoting(true)}
          className={buttonClass({
            variant: 'quiet',
            className: '-ml-2 self-start sm:ml-0 sm:self-center',
          })}
        >
          {films.addNote}
        </button>
      ) : (
        <div ref={noteBox} className="sm:order-last sm:basis-full">
          <TextArea
            label={films.note(name)}
            hideLabel
            hint={films.noteHint}
            name={live ? undefined : 'nota'}
            rows={2}
            value={item.note}
            onChange={(e) => onNote(e.target.value)}
          />
        </div>
      )}
      <div className="flex flex-wrap gap-2 sm:shrink-0">
        <button
          type="submit"
          id={buttonId(item.film, 'up')}
          name="mover"
          value={`${index}:cima`}
          disabled={index === 0}
          aria-label={films.up(name)}
          onClick={inPlace(() => onMove(-1))}
          className={ARROW}
        >
          <span aria-hidden="true">↑</span>
        </button>
        <button
          type="submit"
          id={buttonId(item.film, 'down')}
          name="mover"
          value={`${index}:baixo`}
          disabled={index === count - 1}
          aria-label={films.down(name)}
          onClick={inPlace(() => onMove(1))}
          className={ARROW}
        >
          <span aria-hidden="true">↓</span>
        </button>
        <button
          type="submit"
          id={buttonId(item.film, 'remove')}
          name="tirar"
          value={index}
          aria-label={films.remove(name)}
          onClick={inPlace(onRemove)}
          className={buttonClass({ variant: 'secondary' })}
        >
          {films.removeText}
        </button>
      </div>
    </div>
  )
}
