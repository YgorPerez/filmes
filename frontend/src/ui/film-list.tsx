import {
  removeList,
  saveList,
  editOf,
  cloneList,
  createList,
} from '#/content/list-mutations'
import { MutationForm } from '#/ui/post-form'
import type { FilmListJson } from '@filmes/engine'
import {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent,
  type ReactNode,
} from 'react'
import {
  dropped,
  MY_LISTS,
  reorderFilms,
  publicListPath,
  type EditorItem,
  type ListDone,
  type ListRefusal,
  listEditorPath,
} from '#/content/household-form'
import type { SearchAnswer } from '#/platform/catalog-search'
import { useHydrated } from './post-form'
import { TextArea, TextField } from './ds/field'
import { Notice } from './ds/notice'
import { Panel } from './ds/panel'
import { Poster } from './ds/poster'
import { InlineIcon, Icon as DsIcon, Icon } from './ds/icons'
import { useBeforeUnload } from './leave'
import { Option, OptionHint } from './ds/option'
import { Screen } from './ds/screen'
import { AppLink, Button } from './ds/button'
import { buttonClass } from './ds/button-class'
import { VirtualGrid, type GridColumns } from './ds/virtual-grid'
import { FILM_LIST, LIST_EDITOR, MY_LISTS_COPY } from './film-declared'
import { SessionFilmLookup } from './film-lookup'
import { EmptyState } from './ds/empty-state'
import { Skeleton, SkeletonText } from './ds/skeleton'
import { useBack } from './came-from'
import { SocialPage } from './social-page'
import { filmPath } from '#/content/releases-address'
import { field } from '#/content/form-fields'
import { LinkList } from './ds/link-list'
import { YOU_BACK } from './navigation'

// Her Lista's editor (#596, map #459), at `/listas/<id>`: the title, the
// description, numbered or not, public or private, and the films in her
// order, each with her note.
// With the JavaScript, the order changes in place: a film is dragged by its
// handle with a finger or the mouse (pointer events: touch never fires the
// HTML5 drag and drop, #925), or
// moved by its arrows, which the keyboard reaches and which keep the focus
// on the film moved; "Tirar" takes it out, and the Catálogo search puts a
// film at the end; a line read aloud says each change, and nothing is
// saved until "Salvar".
//
// A Lista holds up to 500 films, so with the JavaScript only the rows near
// the screen are on the page (#896, map #887). Nothing the form sends lives
// in a row: the mutation takes each film and its note from editor state,
// including rows that have scrolled out of view. A drag near the top or the bottom of the window scrolls it,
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
    const next = reorderFilms(items, index, by)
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
        <AppLink
          href={publicListPath(list.owner, list.id)}
          className={buttonClass({ variant: 'secondary' })}
        >
          {text.see}
        </AppLink>
      }
    >
      {refusal ? (
        <Notice tone="alert">{MY_LISTS_COPY.refusals[refusal]}</Notice>
      ) : (
        done && <Notice tone="ok">{MY_LISTS_COPY.done[done]}</Notice>
      )}
      <MutationForm
        submit={(_, form) => saveList({ data: editOf(list.id, items, form) })}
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

            <p aria-live="polite" className="sr-only">
              {said}
            </p>
          </Panel>
        </div>
        <SaveBar dirty={dirty} />
      </MutationForm>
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
        <MutationForm
          submit={() => removeList({ data: { id: list.id } })}
          onSubmit={() => {
            sent.current = true
            onUnsaved?.(false)
          }}
          className="flex flex-col items-start gap-3 pt-3"
        >
          <p className="text-body-m text-fg-2">{text.remove.lead}</p>

          <Button type="submit" variant="danger" icon="trash">
            {text.remove.confirm}
          </Button>
        </MutationForm>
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
      <div className="flex items-start gap-2 sm:min-w-0 sm:flex-1 sm:items-center">
        {live && (
          <span
            aria-hidden="true"
            data-drag-handle=""
            onPointerDown={grab}
            className="grid min-h-11 min-w-11 cursor-grab touch-none place-items-center text-fg-2 select-none"
          >
            <InlineIcon name="grip" className="size-[18px]" />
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

            rows={2}
            value={item.note}
            onChange={(e) => onNote(e.target.value)}
          />
        </div>
      )}
      <div className="flex flex-wrap gap-2 sm:shrink-0">
        <button
          type="button"
          id={buttonId(item.film, 'up')}
          disabled={index === 0}
          aria-label={films.up(name)}
          onClick={() => onMove(-1)}
          className={ARROW}
        >
          <span aria-hidden="true">↑</span>
        </button>
        <button
          type="button"
          id={buttonId(item.film, 'down')}
          disabled={index === count - 1}
          aria-label={films.down(name)}
          onClick={() => onMove(1)}
          className={ARROW}
        >
          <span aria-hidden="true">↓</span>
        </button>
        <button
          type="button"
          id={buttonId(item.film, 'remove')}
          aria-label={films.remove(name)}
          onClick={onRemove}
          className={buttonClass({ variant: 'secondary' })}
        >
          {films.removeText}
        </button>
      </div>
    </div>
  )
}

// A Lista (#596, map #459; on the design system in #993, map #985) as
// anyone sees it, at `/u/<handle>/lista/<id>`, under the way back to her
// Perfil:
// the posters in her order, with the place when she numbered it and her
// note under each film. Another logged-in Pessoa may copy it ("Copiar para
// mim", a plain form); she gets "Editar esta Lista" instead. Its Curtidas
// and comments (#602) come last, in the `reactions` slot. For whoever is
// logged in, each poster and title opens the film's page (#1039); a
// visitor has none to open, `/filme` being behind the login. What the engine
// gives is already what the viewer may see (the Visibilidade).
//
// `ListShelf` is a Pessoa's Listas in short, a link each: all of hers at
// `/listas`, which keeps the old look until Você moves (#994). The Perfil
// lists hers with `ProfileLists` (`profile.tsx`).

const filmYear = (item: { title: string; year: number | null }) =>
  item.year === null ? item.title : `${item.title} (${item.year})`

export function FilmListScreen({
  list,
  name,
  covers,
  viewer,
  reactions,
}: {
  list: FilmListJson
  /** Her name. */
  name: string
  covers: Readonly<Record<string, string | null>>
  viewer: 'owner' | 'other' | 'visitor'
  /** `<Reactions>` of a public Lista. */
  reactions?: ReactNode
}) {
  // Where she came from (the Feed, a Perfil), else the dona's Perfil.
  const back = useBack({
    href: `/u/${encodeURIComponent(list.owner)}#listas`,
    label: FILM_LIST.back(viewer === 'owner' ? null : name),
  })
  return (
    <SocialPage
      title={list.title}
      lead={list.description ?? undefined}
      back={back}
    >
      <div className="flex flex-col gap-3">
        <ListMeta list={list} />
        <ListActions id={list.id} viewer={viewer} />
      </div>
      {list.items.length === 0 ? (
        <EmptyState icon="list" title={FILM_LIST.empty}>
          {FILM_LIST.emptyHint}
        </EmptyState>
      ) : (
        // The Galeria's scale (#924): 3 posters on a phone, 4 from 560px.
        <ol className="grid grid-cols-3 gap-x-3 gap-y-5 font-ui min-[560px]:grid-cols-4">
          {list.items.map((item, index) => (
            <li key={item.film} className="flex min-w-0 flex-col gap-1.5">
              <div className="relative">
                {viewer === 'visitor' ? (
                  <Poster
                    src={covers[item.film] ?? null}
                    title={item.title}
                    sizes="(min-width: 720px) 160px, (min-width: 560px) 22vw, 31vw"
                    priority={index === 0}
                  />
                ) : (
                  // The title below is the link a screen reader hears.
                  <AppLink
                    href={filmPath(item.film)}
                    tabIndex={-1}
                    aria-hidden="true"
                    className="block"
                  >
                    <Poster
                      src={covers[item.film] ?? null}
                      title={item.title}
                      sizes="(min-width: 720px) 160px, (min-width: 560px) 22vw, 31vw"
                      priority={index === 0}
                    />
                  </AppLink>
                )}
                {list.ranked && (
                  <span
                    aria-hidden="true"
                    className="absolute top-1.5 left-1.5 rounded-xs bg-excluded px-1.5 py-0.5 text-caption text-on-excluded tabular-nums"
                  >
                    {FILM_LIST.position(index + 1)}
                  </span>
                )}
              </div>
              <h2 className="text-control-s text-balance break-words">
                {list.ranked && (
                  <span className="sr-only">
                    {FILM_LIST.position(index + 1)}{' '}
                  </span>
                )}
                {viewer === 'visitor' ? (
                  filmYear(item)
                ) : (
                  <AppLink
                    href={filmPath(item.film)}
                    className="tap-target text-fg underline decoration-line-strong underline-offset-4 hover:decoration-fg"
                  >
                    {filmYear(item)}
                  </AppLink>
                )}
              </h2>
              {item.note !== null && (
                <p className="text-caption text-pretty break-words whitespace-pre-line text-fg-2">
                  {item.note}
                </p>
              )}
            </li>
          ))}
        </ol>
      )}
      {reactions}
    </SocialPage>
  )
}

/** How many films, numbered, private. */
function ListMeta({ list }: { list: FilmListJson }) {
  return (
    <p className="flex flex-wrap gap-x-3 gap-y-1 font-ui text-caption text-fg-2 tabular-nums">
      <span>{FILM_LIST.films(list.items.length)}</span>
      {list.ranked && <span>{FILM_LIST.ranked}</span>}
      {list.visibility === 'private' && (
        <span className="inline-flex items-center gap-1">
          <Icon name="lock" size={14} />
          {FILM_LIST.private}
        </span>
      )}
    </p>
  )
}

/** "Editar esta Lista" for her, "Copiar para mim" for another Pessoa,
 * nothing for a visitor. */
function ListActions({
  id,
  viewer,
}: {
  id: string
  viewer: 'owner' | 'other' | 'visitor'
}) {
  if (viewer === 'owner')
    return (
      <AppLink
        href={listEditorPath(id)}
        className={buttonClass({
          variant: 'secondary',
          className: 'self-start',
        })}
      >
        {FILM_LIST.edit}
      </AppLink>
    )
  if (viewer === 'visitor') return null
  return (
    <MutationForm
      submit={() => cloneList({ data: { id } })}
      className="flex flex-col items-start gap-1.5 font-ui"
    >
      <button type="submit" className={buttonClass({ variant: 'secondary' })}>
        {FILM_LIST.clone}
      </button>
      <span className="text-caption text-fg-2">{FILM_LIST.cloneLead}</span>
    </MutationForm>
  )
}

/** A Lista while it loads: the title, its line and six posters. */
export function FilmListSkeleton() {
  return (
    <SocialPage title={<SkeletonText width="60%" />} busy>
      <SkeletonText width="35%" className="text-caption" />
      <div className="grid grid-cols-3 gap-x-3 gap-y-5 min-[560px]:grid-cols-4">
        {[0, 1, 2, 3, 4, 5].map((film) => (
          <div key={film} className="flex flex-col gap-1.5">
            <Skeleton className="aspect-[2/3] w-full rounded-md" />
            <SkeletonText width="80%" />
          </div>
        ))}
      </div>
    </SocialPage>
  )
}

// `/listas` (#596): her Listas, each a link to its editor, and "Nova
// lista", a plain form with the title that opens the new one, private, in
// the editor. `lists` is null when the engine cannot run here.

export function MyListsScreen({
  lists,
  done,
  refusal,
}: {
  lists: readonly FilmListJson[] | null
  done?: ListDone
  refusal?: ListRefusal
}) {
  const text = MY_LISTS_COPY
  return (
    <Screen title={text.title} lead={text.lead} back={YOU_BACK}>
      {refusal ? (
        <Notice tone="alert">{text.refusals[refusal]}</Notice>
      ) : (
        done && <Notice tone="ok">{text.done[done]}</Notice>
      )}
      <Panel id="nova-lista" title={text.create.title} lead={text.create.lead}>
        <MutationForm
          submit={(_, form) =>
            createList({ data: { title: field(form, 'titulo') ?? '' } })
          }
          className="flex flex-wrap items-end gap-2"
        >
          <div className="min-w-0 flex-1 basis-[220px]">
            <TextField
              label={text.create.label}
              name="titulo"
              required
              maxLength={100}
              autoComplete="off"
            />
          </div>
          <Button type="submit">{text.create.submit}</Button>
        </MutationForm>
      </Panel>
      <Lists lists={lists} />
    </Screen>
  )
}

function Lists({ lists }: { lists: readonly FilmListJson[] | null }) {
  const text = MY_LISTS_COPY
  return lists === null ? (
    <Notice tone="alert">{text.unavailable}</Notice>
  ) : lists.length === 0 ? (
    <EmptyState icon="list" title={text.empty}>
      {text.emptyHint}
    </EmptyState>
  ) : (
    <LinkList
      items={lists.map((list) => ({
        href: listEditorPath(list.id),
        label: list.title,
        hint: [
          FILM_LIST.films(list.items.length),
          list.ranked && FILM_LIST.ranked,
          list.visibility === 'private' && FILM_LIST.private,
        ]
          .filter(Boolean)
          .join(', '),
      }))}
    />
  )
}
