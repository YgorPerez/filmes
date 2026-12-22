import { saveEdit } from '#/content/edits'
import { listVersion, newList } from '@filmes/finder/edits'
import { editOf, cloneList } from '#/content/lists'
import { MutationForm } from '#/ui/post-form'
import type {
  FilmListJson,
  ListsWithFilm,
  PublicCommentJson,
  WatchedMarkPage,
  FilmMatch,
  PanelSlider,
} from '@filmes/engine'
import {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent,
  type ReactNode,
  createContext,
  useContext,
  useId,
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
} from '#/content/session-request'
import type {
  SearchAnswer,
  OnlyOursChoice,
  ServiceChoice,
} from '#/platform/people'
import { useHydrated, PostAnswers, ValidatedForm } from './post-form'
import { TextArea, TextField, Choices } from './ds/field'
import { Notice, EmptyState } from './ds/notice'
import { Screen } from './ds/page-head'
import { Panel } from './ds/panel'
import { Poster } from './ds/poster'
import {
  InlineIcon,
  Icon as DsIcon,
  Icon,
  InlineIcon as QueueIcon,
  InlineIcon as OnlyOursIcon,
} from './ds/icons'
import { useBeforeUnload, usePostedFeedback } from './mutation-submit'
import { Option, OptionHint, MarkText } from './ds/option'
import { AppLink, Button, BusyLabel } from './ds/button'
import { buttonClass, CHOICE_PILL, FIELD } from './ds/button-class'
import { VirtualGrid, type GridColumns } from './ds/virtual-grid'
import {
  FILM_LIST,
  LIST_EDITOR,
  MY_LISTS_COPY,
  FILM_PAGE,
  FILM_SOCIAL,
} from './film-declared'
import { SessionFilmLookup } from './film-lookup'
import { Skeleton, SkeletonText } from './ds/skeleton'
import { useBack } from './came-from'
import { SocialPage } from './feed'
import {
  filmPath,
  titleListsPath,
  titlePath,
  importsPath,
  MY_TASTE,
  QUEUE_PATH,
} from '#/content/paths'
import { field } from '#/content/form-fields'
import { LinkList } from './ds/fold-row'
import { YOU_BACK, weekdayDate, shortDate } from './dates'
import { REACTIONS } from './social-labels'
import { FilmListRows } from './film-view'
import { ratingText } from './ds/nota'
import { watchedPath, type ReactionAnswer } from '#/content/person-action'
import type { ReactionsData } from '#/platform/lists'
import { FlagDialog, ModerationDialog, Reactions } from './profile'
import { REASON_OPTIONS, MODERATION, targetSubject } from './account-labels'
import { queueActionSubmit } from '#/content/operations'
import type { QueueNotice, QueueRefusal } from '#/content/gallery-search'
import type { QueueEntry, QueuePage, QueueSuggestion } from '#/platform/imports'
import { QUEUE } from './import-status'
import {
  PosterCover,
  TapeCase,
  FilmTitle as QueueFilmTitle,
} from './ds/film-cover'
import { Alert, Submit, ActionTextField } from './person-parts'
import { Breakable } from './ds/avatar'
import { CatalogCombobox, SearchResultRow } from './catalog-combobox'
import {
  filmOptions,
  useSearchCovers,
  filmItem,
  foundTitle,
  searchFilms,
} from './film-search'
import { controlValues } from './session-actions'
import type { SessionHouseholdChoice } from '#/platform/sessions'
import { HOUSEHOLD_DEFAULTS } from './household-settings'
import { presetSummary, ONLY_OURS } from './request-summary'
import { Segmented } from './ds/segmented'
import { asHeld } from './service-ids'
import { ServiceLogo } from './explore-tabs'

// Her Lista's editor (#596, map #459), at `/listas/<id>`: the title, the description, numbered or not, public or
// private, and the films in her order, each with her note. With the JavaScript, the order changes in place: a film is
// dragged by its handle with a finger or the mouse (pointer events: touch never fires the HTML5 drag and drop, #925),
// or moved by its arrows, which the keyboard reaches and which keep the focus on the film moved; "Tirar" takes it
// out, and the Catálogo search puts a film at the end; a line read aloud says each change, and nothing is saved until
// "Salvar".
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
  ].map((row) => ({
    row,
    index: Number(row.dataset.listIndex),
  }))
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
  actor: string
  fractions?: Record<string, number>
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
  actor,
  initial,
  covers = {},
  fractions = {},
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
      lead={`Editando como ${actor}`}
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
        submit={(_, form) =>
          saveEdit({
            id: crypto.randomUUID(),
            person: list.owner,
            version: listVersion(list),
            list: editOf(list.id, items, form),
          })
        }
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
                    fraction={fractions[item.film]}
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
          submit={() =>
            saveEdit({
              operation: 'delete',
              id: crypto.randomUUID(),
              person: list.owner,
              list,
              version: listVersion(list),
            })
          }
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

const ARROW = buttonClass({ variant: 'secondary', className: 'w-11 px-0' })

/** A film of the Lista: its place when numbered, a small poster, the
 * title, her note, and the arrows and "Tirar". With the JavaScript, an
 * empty note is a "+ comentário" button until she opens it (#1044): five empty
 * boxes were 1 000 px of nothing. On a phone the row is three lines (the
 * title, the note, the buttons); from `sm` up it is one (#1107), the
 * handle, the place and the title on the left and "+ comentário" and the
 * buttons on the right, and a note she wrote goes under it, whole width:
 * at 100 px a row, 50 films were 5 000 px. */
function Row({
  fraction,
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
  fraction?: number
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
          fraction={fraction}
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
          <Icon name="chevronDown" className="rotate-180" />
        </button>
        <button
          type="button"
          id={buttonId(item.film, 'down')}
          disabled={index === count - 1}
          aria-label={films.down(name)}
          onClick={() => onMove(1)}
          className={ARROW}
        >
          <Icon name="chevronDown" />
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

// A Lista (#596, map #459; on the design system in #993, map #985) as anyone sees it, at `/u/<handle>/lista/<id>`,
// under the way back to her Perfil: the posters in her order, with the place when she numbered it and her note under
// each film. Another logged-in Pessoa may copy it ("Copiar para mim", a plain form); she gets "Editar esta Lista"
// instead. Its Curtidas and comments (#602) come last, in the `reactions` slot. For whoever is logged in, each poster
// and title opens the film's page (#1039); a visitor has none to open, `/filme` being behind the login. What the
// engine gives is already what the viewer may see (the Visibilidade).
//
// `ListShelf` is a Pessoa's Listas in short, a link each: all of hers at `/listas`, which keeps the old look until
// Você moves (#994). The Perfil lists hers with `ProfileLists` (`profile.tsx`).

const filmYear = (item: { title: string; year: number | null }) =>
  item.year === null ? item.title : `${item.title} (${item.year})`

export function FilmListScreen({
  fractions = {},
  list,
  name,
  covers,
  viewer,
  reactions,
}: {
  fractions?: Record<string, number>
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
                <ListPoster
                  item={item}
                  visitor={viewer === 'visitor'}
                  src={covers[item.film]}
                  fraction={fractions[item.film]}
                  priority={index === 0}
                  badge={list.ranked}
                />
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

function ListPoster({
  item,
  visitor,
  src,
  fraction,
  priority,
  badge,
}: {
  item: FilmListJson['items'][number]
  visitor: boolean
  src: string | null
  fraction?: number
  priority: boolean
  /** The place sits over the corner: without a cover, the title starts
   * under it. */
  badge: boolean
}) {
  const poster = (
    <Poster
      fraction={visitor ? undefined : fraction}
      src={src}
      title={item.title}
      sizes="(min-width: 720px) 160px, (min-width: 560px) 22vw, 31vw"
      priority={priority}
      className={badge ? 'has-[.cover-title]:pt-6' : undefined}
    />
  )
  if (visitor) return poster
  // The title below is the link a screen reader hears.
  return (
    <AppLink
      href={filmPath(item.film)}
      tabIndex={-1}
      aria-hidden="true"
      className="block"
    >
      {poster}
    </AppLink>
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
            <Skeleton shape="md" className="aspect-[2/3] w-full" />
            <SkeletonText width="80%" />
          </div>
        ))}
      </div>
    </SocialPage>
  )
}

// `/listas` (#596): her Listas, each a link to its editor, and "Nova lista", a plain form with the title that opens
// the new one, private, in the editor. `lists` is null when the engine cannot run here.

export function MyListsScreen({
  actor,
  person,
  lists,
  done,
  refusal,
}: {
  actor: string
  person: string
  lists: readonly FilmListJson[] | null
  done?: ListDone
  refusal?: ListRefusal
}) {
  const text = MY_LISTS_COPY
  return (
    <Screen title={text.title} lead={text.lead} back={YOU_BACK}>
      <p className="text-body-m text-fg-2">Criando como {actor}</p>
      {refusal ? (
        <Notice tone="alert">{text.refusals[refusal]}</Notice>
      ) : (
        done && <Notice tone="ok">{text.done[done]}</Notice>
      )}
      <Panel id="nova-lista" title={text.create.title} lead={text.create.lead}>
        <MutationForm
          submit={(_, form) =>
            saveEdit({
              id: crypto.randomUUID(),
              person,
              ...newList(field(form, 'titulo') ?? ''),
            })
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

// `/filme/<id>/listas` and `/serie/<id>/listas` (#1174, map #1173): every public Lista with the title that she may
// see, the ones of whom she follows first, 50 a page, each a row to the Lista's page. The way back goes to the
// title's page. The pages are links, so they work before the JavaScript.

const PAGE_LINK =
  'inline-flex min-h-11 items-center text-control-s text-brand-ink underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink'

/** The page, or the block that says the engine failed (`null`). */
export function FilmListsScreen({ lists }: { lists: ListsWithFilm | null }) {
  const back = useBack(
    lists === null
      ? { href: '/', label: FILM_PAGE.unknown.home }
      : { href: titlePath(lists.film, lists.kind), label: lists.title ?? '' },
  )
  if (lists === null)
    return (
      <SocialPage title={FILM_PAGE.unavailableTitle} back={back}>
        <EmptyState icon="alert" title={FILM_PAGE.unavailableTitle}>
          {FILM_PAGE.unavailable}
        </EmptyState>
      </SocialPage>
    )
  const { page } = FILM_SOCIAL
  return (
    <SocialPage
      title={page.title(lists.title ?? '')}
      lead={page.total(lists.total)}
      back={back}
    >
      {lists.lists.length === 0 ? (
        <EmptyState icon="film" title={page.empty}>
          {page.emptyHint}
        </EmptyState>
      ) : (
        <FilmListRows lists={lists.lists} />
      )}
      {(lists.page > 1 || lists.more) && (
        <nav aria-label={page.pages} className="flex justify-between gap-4">
          {lists.page > 1 ? (
            <AppLink
              href={titleListsPath(lists.film, lists.kind, lists.page - 1)}
              className={PAGE_LINK}
            >
              {page.previous}
            </AppLink>
          ) : (
            <span />
          )}
          {lists.more && (
            <AppLink
              href={titleListsPath(lists.film, lists.kind, lists.page + 1)}
              className={PAGE_LINK}
            >
              {page.next}
            </AppLink>
          )}
        </nav>
      )}
    </SocialPage>
  )
}

const WATCHED_PAGE = {
  /** The way back: her Perfil, where the film is in "Já viu". */
  back: (name: string) => `Perfil de ${name}`,
  /** The line under the title. */
  lead: (name: string, kind: 'film' | 'show') =>
    `${name} viu ${kind === 'show' ? 'esta série' : 'este filme'}.`,
  marks: 'O que marcou',
  rating: (n: number) => `Nota ${ratingText(n)}`,
  night: (day: string) => `Numa Sessão em ${weekdayDate(day)}`,
  /** Neither a Nota nor a Sessão: a Já visto alone. */
  seen: 'Viu, sem nota',
} as const

// `/u/<handle>/viu/<film>` (#1682, map #1676): one film of her Perfil's "Já viu", open to whoever sees it there. The
// way back to her Perfil, the film (its poster and title open its page for whoever is logged in, as on the Diário
// entry's page), what she marked (her Nota, each Sessão night), then its Curtidas and comments. Anyone else logged in
// can Denunciar the mark, an admin Ocultar it; an Oculto mark shows to her and the admins with the notice.

export function WatchedScreen({
  mark,
  cover = null,
  viewer = null,
  reactions,
  answer,
  editing,
  moderation,
  notice,
}: {
  mark: WatchedMarkPage
  /** The film's poster. */
  cover?: string | null
  /** The logged-in Pessoa, and whether an admin; null for nobody. */
  viewer?: { person: string; admin: boolean } | null
  /** Null when they could not be read. */
  reactions: ReactionsData | null
  answer?: ReactionAnswer
  editing?: string
  moderation?: (comment: PublicCommentJson) => ReactNode
  /** What the last Moderação form said. */
  notice?: ReactNode
}) {
  const linked = viewer !== null
  const back = watchedPath(mark.handle, mark.film)
  return (
    <SocialPage
      title={<FilmTitle mark={mark} linked={linked} />}
      lead={WATCHED_PAGE.lead(mark.name, mark.kind)}
      back={{
        href: `/u/${encodeURIComponent(mark.handle)}`,
        label: WATCHED_PAGE.back(mark.name),
      }}
    >
      {cover && <FilmCover mark={mark} cover={cover} linked={linked} />}
      <article className="flex flex-col gap-4">
        {mark.hidden && (
          <Notice tone="alert">
            {REACTIONS.hidden(shortDate(mark.hidden.on), mark.hidden.reason)}
          </Notice>
        )}
        <Marks mark={mark} />
        <MarkModeration mark={mark} viewer={viewer} back={back} />
      </article>
      {reactions && (
        <Reactions
          data={reactions}
          back={back}
          answer={answer}
          editing={editing}
          moderation={moderation}
          notice={notice}
        />
      )}
    </SocialPage>
  )
}

/** Her Nota and each Sessão night; a bare Já visto says so. */
function Marks({ mark }: { mark: WatchedMarkPage }) {
  const lines = [
    ...(mark.rating === null ? [] : [WATCHED_PAGE.rating(mark.rating)]),
    ...mark.nights.map(WATCHED_PAGE.night),
  ]
  return (
    <ul
      aria-label={WATCHED_PAGE.marks}
      className="flex flex-col gap-1 font-ui text-body-m text-fg tabular-nums"
    >
      {(lines.length === 0 ? [WATCHED_PAGE.seen] : lines).map((line) => (
        <li key={line}>{line}</li>
      ))}
    </ul>
  )
}

/** Denunciar for anyone else logged in; Ocultar too for an admin, unless
 * it is hidden already. Nothing on her own mark. */
function MarkModeration({
  mark,
  viewer,
  back,
}: {
  mark: WatchedMarkPage
  viewer: { person: string; admin: boolean } | null
  back: string
}) {
  if (viewer === null || viewer.person === mark.handle) return null
  const subject = targetSubject(mark.target, mark.name)
  const { hide } = MODERATION
  return (
    <div className="-ml-2 flex flex-wrap gap-1">
      <FlagDialog target={mark.target} subject={subject} back={back} />
      {viewer.admin && !mark.hidden && (
        <ModerationDialog
          values={{ acao: 'ocultar-item', alvo: mark.target }}
          open={hide.open}
          title={hide.title(subject)}
          lead={hide.lead}
          back={back}
          submit={hide.confirm}
          sending={hide.sending}
          danger
        >
          <Choices
            legend={hide.reason}
            name="motivo"
            options={REASON_OPTIONS}
            required
          />
        </ModerationDialog>
      )}
    </div>
  )
}

/** The film's title, a link to its page for whoever is logged in. */
function FilmTitle({
  mark,
  linked,
}: {
  mark: WatchedMarkPage
  linked: boolean
}) {
  if (!linked) return mark.title
  return (
    <AppLink
      href={filmPath(mark.film)}
      className="text-fg underline decoration-line-strong underline-offset-4 hover:decoration-fg"
    >
      {mark.title}
    </AppLink>
  )
}

/** The film's poster, a link to its page too when the title is one. */
function FilmCover({
  mark,
  cover,
  linked,
}: {
  mark: WatchedMarkPage
  cover: string
  linked: boolean
}) {
  if (!linked)
    return (
      <Poster
        src={cover}
        title={mark.title}
        sizes="160px"
        priority
        className="w-28 min-[560px]:w-40"
      />
    )
  return (
    // The title above is the link a screen reader hears.
    <AppLink
      href={filmPath(mark.film)}
      tabIndex={-1}
      aria-hidden="true"
      className="block w-28 min-[560px]:w-40"
    >
      <Poster src={cover} title={mark.title} sizes="160px" priority />
    </AppLink>
  )
}

/** The page while it loads: the title, its line and the marks. */
export function WatchedSkeleton() {
  return (
    <SocialPage title={<SkeletonText width="65%" />} busy>
      <div className="flex flex-col">
        <SkeletonText width="40%" className="text-caption" />
        <SkeletonText width="30%" />
      </div>
    </SocialPage>
  )
}

/** What the last decision did, and on which film (`item`, to take it
 * back, and its `title`). */
export type QueueDoneView = {
  notice: QueueNotice
  resolved?: number
  left?: number
  item?: string
  title?: string
}

/** The Catálogo search one film's card asked for (`?buscar=&para=`). */
export type QueueSearchView = { item: string; answer: SearchAnswer }

/** Whose import sent the Dono here (`de`), carried by every form of the
 * page so it comes back to the same back pill (#274). */
const FromContext = createContext<string | undefined>(undefined)

/** A form of the queue: a POST to `/fila/acao`, by `fetch` once the
 * JavaScript is in (#240). `children` see whether its post is running. */
function QueueForm({
  values,
  action,
  id,
  label,
  className = 'flex flex-col gap-xl',
  children,
}: {
  values?: Record<string, string | undefined>
  action: 'confirmar' | 'descartar' | 'reprocessar' | 'reabrir'
  id?: string
  label?: string
  className?: string
  children: (busy: boolean) => ReactNode
}) {
  return (
    <ValidatedForm
      submit={queueActionSubmit}
      values={{ ...values, acao: action, id, de: useContext(FromContext) }}
      action="/fila/acao"
      label={label}
      className={className}
    >
      {(busy) => <>{children(busy)}</>}
    </ValidatedForm>
  )
}

/** The resolution queue (`QUEUE_PATH`): the films of the imports that wait
 * for the Dono, one card each, with TMDB's suggestions (poster and
 * synopsis, to tell twins apart), the Catálogo search for another title,
 * the link as a last resort, and the reasons to take a film out. What the
 * last decision did names the film, with Desfazer. `queue` is null when
 * the engine cannot run here. `from`, the Pessoa whose import sent her
 * here, takes the back pill to that import ("Importar · Olga", #274).
 * Each card says the Nota the file gave, and whose taste it goes to, "seu"
 * for `viewer` (#932). */
export function QueueScreen({
  queue,
  done,
  refusal,
  search,
  from,
  viewer,
}: {
  queue: QueuePage | null
  done?: QueueDoneView
  refusal?: QueueRefusal
  search?: QueueSearchView
  from?: string
  /** The logged-in Pessoa's slug: her taste is "seu gosto" (#932). */
  viewer?: string
}) {
  const { feedback, onAnswer } = usePostedFeedback()
  const fromName = from === undefined ? undefined : queue?.names[from]
  const [back, backTo] =
    from !== undefined && fromName !== undefined
      ? [QUEUE.backFrom(fromName), importsPath(from, false)]
      : [QUEUE.back, `${MY_TASTE}/importar`]
  return (
    <FromContext value={fromName === undefined ? undefined : from}>
      <PostAnswers onAnswer={onAnswer}>
        <Screen
          title={QUEUE.title}
          lead={QUEUE.lead}
          back={{ href: backTo, label: back }}
        >
          {(refusal || done) && (
            <div ref={feedback}>
              {refusal && <Alert>{QUEUE.refusals[refusal]}</Alert>}
              {done && <Done done={done} />}
            </div>
          )}
          {!queue ? (
            <Alert>{QUEUE.unavailable}</Alert>
          ) : (
            <Waiting queue={queue} search={search} viewer={viewer} />
          )}
        </Screen>
      </PostAnswers>
    </FromContext>
  )
}

/** The films that wait, each a card, and TMDB's attribution. */
function Waiting({
  queue,
  search,
  viewer,
}: {
  queue: QueuePage
  search?: QueueSearchView
  viewer?: string
}) {
  return (
    <>
      {queue.items.length === 0 ? (
        <p className="text-ink-2">{QUEUE.empty}</p>
      ) : (
        <>
          <ul className="flex flex-col gap-2xl">
            {queue.items.map((item) => (
              <Card
                key={item.id}
                item={item}
                names={queue.names}
                viewer={viewer}
                search={search?.item === item.id ? search.answer : null}
                first={item.id === firstSuggested(queue)}
              />
            ))}
          </ul>
          {/* Only with a film waiting: TMDB has nothing to find in an
              empty queue (#348). */}
          <Reprocess />
        </>
      )}
      {queue.attributions.length > 0 && (
        <p className="text-source text-ink-2">{QUEUE.attribution}</p>
      )}
    </>
  )
}

/** "Procurar de novo": TMDB asked again for every film that waits. */
function Reprocess() {
  return (
    <QueueForm
      action="reprocessar"
      label={QUEUE.reprocess}
      className="flex flex-col gap-md border-t border-rule pt-2xl"
    >
      {(busy) => (
        <>
          <p className="max-w-[60ch] text-meta text-ink-2">
            {QUEUE.reprocessLead}
          </p>
          <Submit disabled={busy}>
            <BusyLabel
              busy={busy}
              label={QUEUE.reprocess}
              pending={QUEUE.busy.reprocess}
            />
          </Submit>
        </>
      )}
    </QueueForm>
  )
}

/** The first film with TMDB's suggestions: its first one is the page's
 * one orange button (#274). */
const firstSuggested = (queue: QueuePage) =>
  queue.items.find((item) => item.candidates.length > 0)?.id

/** The last decision, naming the film, with Desfazer when it can be. */
function Done({ done }: { done: QueueDoneView }) {
  const undoable =
    done.item !== undefined &&
    (done.notice === 'confirmado' || done.notice === 'descartado')
  return (
    <div className="flex flex-col gap-xs">
      {/* What went through says it with the check (#1363); "já estava
          decidido assim" is a plain fact. */}
      <Notice tone={done.notice === 'igual' ? 'info' : 'ok'}>
        {QUEUE.notices[done.notice](done.title, done.resolved, done.left)}
      </Notice>
      {undoable && (
        <QueueForm action="reabrir" id={done.item} className="self-start">
          {(busy) => (
            <Button
              type="submit"
              variant="quiet"
              disabled={busy}
              aria-label={QUEUE.undoLabel(done.title ?? '')}
            >
              <BusyLabel
                busy={busy}
                label={QUEUE.undo}
                pending={QUEUE.busy.reopen}
              />
            </Button>
          )}
        </QueueForm>
      )}
    </div>
  )
}

/** The film the import could not place: its tape with the title the
 * file gave on the cover, as Dar notas shows one with no poster (#274). */
function BlankTape({ title }: { title: string }) {
  return (
    <div aria-hidden="true" className="w-20 shrink-0">
      <TapeCase small cover={<span className="line-clamp-6">{title}</span>} />
    </div>
  )
}

/** The Nota each file gave the film (#932), who first (#1421): "Você
 * deu 6 · da planilha", "Você" for the viewer and the others by name, and
 * a CSV's file name after it, quieter. */
function Ratings({
  item,
  names,
  viewer,
}: {
  item: QueueEntry
  names: Record<string, string>
  viewer?: string
}) {
  if (item.ratings.length === 0) return null
  return (
    <ul className="flex flex-col gap-2xs text-evidence">
      {item.ratings.map(({ person, rating, source }) => {
        const file = QUEUE.ratingFile(source)
        return (
          <li key={person}>
            {QUEUE.rating(
              rating,
              source,
              person === viewer ? QUEUE.you : (names[person] ?? person),
            )}
            {file !== null && (
              // A file name breaks at its separators only (#1363).
              <span className="block text-meta text-ink-2">
                <Breakable text={file} />
              </span>
            )}
          </li>
        )
      })}
    </ul>
  )
}

type CardProps = {
  item: QueueEntry
  names: Record<string, string>
  viewer?: string
  search: SearchAnswer | null
  /** The first card with suggestions: its first one is the one orange
   * button (#274). */
  first: boolean
}

function Card({ item, names, viewer, search, first }: CardProps) {
  const title = QUEUE.item(item.name, item.year)
  const headingId = `fila-${item.id}`
  const lost = item.candidates.length === 0
  return (
    <li>
      <section
        aria-labelledby={headingId}
        className="flex flex-col gap-xl rounded-card border border-rule bg-surface px-xl pt-2xl pb-xl"
      >
        <div className="flex items-start gap-xl">
          <BlankTape title={title} />
          <div className="flex min-w-0 flex-col gap-xs">
            <h2 id={headingId} className="font-display text-title">
              {title}
            </h2>
            <p className="text-meta text-ink-2">{item.reason}</p>
            <Ratings item={item} names={names} viewer={viewer} />
            <p className="text-meta">
              {QUEUE.stake(
                item.people
                  .filter((p) => p !== viewer)
                  .map((p) => names[p] ?? p),
                viewer !== undefined && item.people.includes(viewer),
              )}
            </p>
          </div>
        </div>
        {item.candidates.length > 0 && (
          <Suggestions item={item} first={first} />
        )}
        {/* One fold for the other ways: the Catálogo, then the link
            (#274). Without a suggestion it is the only way, so it opens
            and asks the question (#1292). */}
        <Fold
          summary={lost ? QUEUE.which : QUEUE.search}
          open={lost || search !== null}
        >
          <FindInCatalog item={item} title={title} search={search} />
          <div className="flex flex-col gap-sm border-t border-rule pt-lg">
            <p className="font-display text-field-label">{QUEUE.link}</p>
            <Confirm id={item.id} title={title} />
          </div>
        </Fold>
        <Discard id={item.id} title={title} />
      </section>
    </li>
  )
}

/** The card's fold: a row under a rule with the drawn chevron, not a
 * bordered box inside the card (#274, no card in a card). */
function Fold({
  summary,
  open,
  children,
}: {
  summary: string
  open: boolean
  children: ReactNode
}) {
  return (
    <details open={open} className="group/fold border-t border-rule pt-xs">
      <summary className="flex min-h-touch cursor-pointer list-none items-center justify-between gap-sm font-semibold select-none [&::-webkit-details-marker]:hidden">
        {summary}
        <QueueIcon
          name="chevron"
          className="size-[18px] shrink-0 text-ink-2 transition-[rotate] group-open/fold:rotate-180 motion-reduce:transition-none"
        />
      </summary>
      <div className="flex flex-col gap-lg pt-md">{children}</div>
    </details>
  )
}

/** TMDB's films with the title, each with its poster and synopsis and
 * confirmed with one tap. */
function Suggestions({ item, first }: { item: QueueEntry; first: boolean }) {
  return (
    <div className="flex flex-col gap-xs border-t border-rule pt-lg">
      <h3 className="font-display text-label text-ink-2 uppercase">
        {QUEUE.candidates}
      </h3>
      <ul className="flex flex-col">
        {item.candidates.map((candidate, index) => (
          <Suggestion
            key={candidate.tmdb}
            id={item.id}
            candidate={candidate}
            primary={first && index === 0}
          />
        ))}
      </ul>
    </div>
  )
}

function Suggestion({
  id,
  candidate,
  primary,
}: {
  id: string
  candidate: QueueSuggestion
  primary: boolean
}) {
  const label = QUEUE.item(candidate.title, candidate.year)
  const details = QUEUE.details(candidate)
  return (
    <li className="flex items-start gap-md border-rule py-md not-first:border-t">
      <div className="w-20 shrink-0">
        <TapeCase
          small
          cover={
            <PosterCover
              src={candidate.poster}
              title={label}
              alt={QUEUE.poster(label)}
              sizes="80px"
              load="lazy"
              fallback={
                <span aria-hidden="true" className="line-clamp-6">
                  {label}
                </span>
              }
            />
          }
        />
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-2xs">
        <QueueFilmTitle
          title={candidate.title}
          year={candidate.year}
          original={candidate.originalTitle}
          href={candidate.link}
          newTab
          titleClassName="font-display text-row-title text-ink [&_a]:decoration-rule [&_a]:underline-offset-3 [&_a:hover]:decoration-ink"
        />
        {details && <span className="text-meta">{details}</span>}
        {candidate.overview ? (
          <p className="line-clamp-2 text-meta text-ink-2">
            {candidate.overview}
          </p>
        ) : (
          candidate.language && (
            <p className="text-meta text-ink-2">{QUEUE.noOverview}</p>
          )
        )}
        <QueueForm
          values={{ filme: candidate.link }}
          action="confirmar"
          id={id}
          className="mt-xs self-start"
        >
          {(busy) => (
            <>
              <Button
                type="submit"
                variant={primary ? 'primary' : 'secondary'}
                disabled={busy}
                aria-label={QUEUE.pickLabel(
                  label,
                  details ?? candidate.originalTitle,
                )}
              >
                <BusyLabel
                  busy={busy}
                  label={QUEUE.pick}
                  pending={QUEUE.busy.confirm}
                />
              </Button>
            </>
          )}
        </QueueForm>
      </div>
    </li>
  )
}

/** The Catálogo search for this film: a GET to the queue with the film it
 * is for (`para`), each result confirmed with one tap. */
function FindInCatalog({
  item,
  title,
  search,
}: {
  item: QueueEntry
  title: string
  search: SearchAnswer | null
}) {
  const live = useHydrated()
  if (live) return <LiveFind item={item} title={title} search={search} />
  return (
    <div className="flex flex-col gap-lg">
      <form
        method="get"
        action={QUEUE_PATH}
        role="search"
        aria-label={QUEUE.searchLabel(title)}
        className="flex flex-wrap items-end gap-sm"
      >
        <label className="flex min-w-0 flex-1 basis-[200px] flex-col gap-xs">
          <span className="font-display text-field-label">
            {QUEUE.searchField}{' '}
            <span className="font-body font-normal text-ink-2">
              {QUEUE.searchHint}
            </span>
          </span>
          <input
            type="search"
            name="buscar"
            defaultValue={search?.query ?? item.name}
            required
            autoComplete="off"
            className={`${FIELD} w-full`}
          />
        </label>
        <Submit>{QUEUE.searchSubmit}</Submit>
      </form>
      {search && <Found item={item} answer={search} />}
    </div>
  )
}

/** The search with the JavaScript: the Catálogo combobox (#924), then
 * the film picked with its "É este". */
function LiveFind({
  item,
  title,
  search,
}: {
  item: QueueEntry
  title: string
  search: SearchAnswer | null
}) {
  const [picked, setPicked] = useState<FilmMatch | null>(null)
  return (
    <search
      aria-label={QUEUE.searchLabel(title)}
      className="flex flex-col gap-lg"
    >
      <CatalogCombobox
        label={QUEUE.searchField}
        hint={QUEUE.searchHint}
        initial={search}
        initialQuery={search?.query ?? item.name}
        search={searchFilms}
        optionsOf={filmOptions}
        onPick={setPicked}
      />
      {picked && (
        <ul className="flex flex-col">
          <FoundFilm item={item} film={picked} poster={null} />
        </ul>
      )}
    </search>
  )
}

function Found({ item, answer }: { item: QueueEntry; answer: SearchAnswer }) {
  const films = 'found' in answer ? answer.found.films : []
  const covers = useSearchCovers(films.map((f) => f.id))
  if ('refused' in answer) return <Alert>{QUEUE.refusals.indisponivel}</Alert>
  if (films.length === 0)
    return <p className="text-meta text-ink-2">{QUEUE.none}</p>
  return (
    <div className="flex flex-col gap-xs">
      <p role="status" className="text-meta text-ink-2">
        {QUEUE.found(answer.query)}
      </p>
      <ul className="flex flex-col">
        {films.map((film) => (
          <FoundFilm
            key={film.id}
            item={item}
            film={film}
            poster={covers[film.id] ?? null}
          />
        ))}
      </ul>
    </div>
  )
}

/** A film found, with "É este". */
function FoundFilm({
  item,
  film,
  poster,
}: {
  item: QueueEntry
  film: FilmMatch
  poster: string | null
}) {
  const covers = useSearchCovers(poster === null ? [film.id] : [])
  const label = QUEUE.item(foundTitle(film).title, film.year)
  const directors = film.directors.join(', ')
  return (
    <li className="flex items-center justify-between gap-md border-rule py-sm not-first:border-t">
      <SearchResultRow
        item={filmItem(film)}
        poster={poster ?? covers[film.id] ?? null}
      />
      <QueueForm
        values={{ filme: film.id }}
        action="confirmar"
        id={item.id}
        className="shrink-0"
      >
        {(busy) => (
          <>
            <Button
              type="submit"
              variant="secondary"
              disabled={busy}
              aria-label={QUEUE.pickLabel(label, directors || null)}
            >
              <BusyLabel
                busy={busy}
                label={QUEUE.pick}
                pending={QUEUE.busy.confirm}
              />
            </Button>
          </>
        )}
      </QueueForm>
    </li>
  )
}

/** The film the Dono names by its link: an IMDb or a TMDB link, or a
 * tconst. */
function Confirm({ id, title }: { id: string; title: string }) {
  return (
    <QueueForm
      action="confirmar"
      id={id}
      label={`${QUEUE.confirm} ${title}`}
      className="flex flex-col gap-sm sm:flex-row sm:items-end"
    >
      {(busy) => (
        <>
          <div className="min-w-0 flex-1">
            <ActionTextField
              name="filme"
              label={QUEUE.film}
              hint={QUEUE.filmHint}
              required
            />
          </div>
          <Submit disabled={busy}>
            <BusyLabel
              busy={busy}
              label={QUEUE.confirm}
              pending={QUEUE.busy.confirm}
            />
          </Submit>
        </>
      )}
    </QueueForm>
  )
}

/** Out of the queue, with one of the reasons, one button each. */
function Discard({ id, title }: { id: string; title: string }) {
  return (
    <QueueForm
      action="descartar"
      id={id}
      label={`${QUEUE.discard}: ${title}`}
      className="flex flex-col gap-xs border-t border-rule pt-lg"
    >
      {(busy) => (
        <>
          <span className="font-display text-field-label">{QUEUE.discard}</span>
          <p className="text-meta text-ink-2">{QUEUE.discardLead}</p>
          <ul className="flex flex-col gap-sm">
            {QUEUE.reasons.map(({ value, label, hint }) => (
              <li
                key={value}
                className="flex flex-wrap items-center gap-x-md gap-y-2xs"
              >
                <Button
                  type="submit"
                  name="motivo"
                  value={value}
                  variant="secondary"
                  disabled={busy}
                  aria-label={QUEUE.reasonLabel(label, title)}
                  aria-describedby={`${id}-${value === 'ignorar' ? 'ignorar' : 'nao-filme'}`}
                >
                  <BusyLabel
                    busy={busy}
                    label={label}
                    pending={QUEUE.busy.discard}
                  />
                </Button>
                <span
                  id={`${id}-${value === 'ignorar' ? 'ignorar' : 'nao-filme'}`}
                  className="min-w-0 flex-1 basis-48 text-meta text-ink-2"
                >
                  {hint}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </QueueForm>
  )
}

// The Casas on Nova Sessão (#489), at the top of "Quem vai assistir?"
// (#1156): each pill (the pill of a Programa or a Clima, #1556) posts the
// form with `usar-casa=<slug>`, and it comes back with the Casa's members as the chips, its Padrões marked on top of
// what the Dono had set, and the Casa kept in `casa` for the Session to
// record. With one chosen, "Sem Casa" takes it away. None when the Dono is
// in no Casa.

const copy = HOUSEHOLD_DEFAULTS.chips

/** One Casa's pill: pressed, it is the Casa the form was filled from. */
function HouseholdPill({
  household,
  pressed,
  busy,
}: {
  household: SessionHouseholdChoice
  pressed: boolean
  busy: boolean
}) {
  return (
    <button
      type="submit"
      name="usar-casa"
      value={household.household}
      disabled={busy}
      aria-pressed={pressed}
      className={CHOICE_PILL}
    >
      {pressed && <OnlyOursIcon name="check" className="size-4 shrink-0" />}
      <MarkText>{household.name}</MarkText>
    </button>
  )
}

export function HouseholdChips({
  households,
  chosen,
  busy,
  sliders = [],
}: {
  households: readonly SessionHouseholdChoice[]
  /** The Painel's sliders, to name the Casa's steps (#505). */
  sliders?: readonly PanelSlider[]
  /** The Casa the form was filled from, by slug. */
  chosen?: string
  busy: boolean
}) {
  const id = useId()
  if (households.length === 0) return null
  const current = households.find((h) => h.household === chosen)
  const said = current ? presetSummary(current.defaults, sliders) : ''
  return (
    <div
      ref={controlValues({ casa: current?.household })}
      role="group"
      aria-labelledby={id}
      className="flex flex-col gap-sm"
    >
      <span id={id} className="font-display text-field-label">
        {copy.title}
      </span>
      <div className="flex flex-wrap gap-sm">
        {households.map((h) => (
          <HouseholdPill
            key={h.household}
            household={h}
            pressed={h.household === current?.household}
            busy={busy}
          />
        ))}
        {current && (
          <button
            type="submit"
            name="usar-casa"
            value=""
            disabled={busy}
            className={CHOICE_PILL}
          >
            <MarkText>{copy.clear}</MarkText>
          </button>
        )}
      </div>
      {/* Chosen, the pressed pill says so; the line is only for what the
          Casa's Padrões mark (#1166). */}
      {(!current || said !== '') && (
        <p className="text-meta text-ink-2">
          {current ? `${copy.chosen(current.name)} · ${said}` : copy.lead}
        </p>
      )}
    </div>
  )
}

// Só o que temos (#500) on Nova Sessão and on the edit form: the Onde step opens on a two-way choice, "Tanto faz | Só
// o que temos" (#1581), Tanto faz picked unless the request already asks Só o que temos (a Casa's Padrões, a draft).
// The radios are `so-o-que-temos`, `sim` or `nao`. With a Casa that has Serviços, the line under it names them and
// they are what the Session asks for: Nova Sessão leaves them to the engine, which takes the Casa's when the Session
// opens; the edit form sends them (`servico`, hidden). With no such Casa, a picker of the most common services of
// Brazil, for this Session only. What hangs on Só o que temos (the line or the picker, and the step's other services
// and offer types) shows only with it, by CSS, so it works before the JavaScript.

/** How many of TMDB's list the picker shows: the most common. */
const COMMON_SERVICES = 12

const onlyOursNameOf = (service: ServiceChoice) =>
  service.name ?? ONLY_OURS.unknownName(service.id)

/** The most common services, and the ones asked that are not among them. */
function pickable(
  offered: readonly ServiceChoice[] | null,
  chosen: ReadonlySet<number>,
): ServiceChoice[] {
  // A service TMDB lists under another id shows under the asked one (#938).
  const common = asHeld((offered ?? []).slice(0, COMMON_SERVICES), chosen)
  const shown = new Set(common.map((s) => s.id))
  const others = [...chosen]
    .filter((id) => !shown.has(id))
    .map(
      (id) =>
        offered?.find((s) => s.id === id) ?? { id, name: null, logo: null },
    )
  return [...common, ...others]
}

/** One service to mark: its logo and name. */
function Service({
  service,
  checked,
}: {
  service: ServiceChoice
  checked: boolean
}) {
  return (
    <li className="flex">
      <label className="flex min-h-touch w-full cursor-pointer items-center gap-sm rounded-card border-(length:--border-width-stroke) border-rule bg-surface px-sm py-xs has-checked:border-2 has-checked:border-ink has-checked:bg-surface-2 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ink">
        <input
          type="checkbox"
          name="servico"
          value={service.id}
          defaultChecked={checked}
          className="size-5 shrink-0 accent-ink"
        />
        <ServiceLogo
          name={onlyOursNameOf(service)}
          logo={service.logo}
          className="size-6"
        />
        <span className="min-w-0 font-display text-control text-ink">
          {onlyOursNameOf(service)}
        </span>
      </label>
    </li>
  )
}

/** The services to mark for this Session, shown while the chip is on.
 * With TMDB's list closed and nothing asked, it says so, unless the step
 * lists services of its own below (`listed`, #1645): then it is not
 * there at all. */
function Picker({
  offered,
  chosen,
  listed,
}: {
  offered: readonly ServiceChoice[] | null
  chosen: ReadonlySet<number>
  listed: boolean
}) {
  const services = pickable(offered, chosen)
  if (services.length === 0 && listed) return null
  return (
    <fieldset className="flex flex-col gap-sm">
      <legend className="sr-only">{ONLY_OURS.picker}</legend>
      <p className="text-meta text-ink-2">{ONLY_OURS.pickLead}</p>
      {services.length === 0 ? (
        <p className="text-meta text-ink-2">{ONLY_OURS.noList}</p>
      ) : (
        <ul className="grid grid-cols-1 gap-sm min-[420px]:grid-cols-2 sm:grid-cols-3">
          {services.map((service) => (
            <Service
              key={service.id}
              service={service}
              checked={chosen.has(service.id)}
            />
          ))}
        </ul>
      )}
      {offered !== null && (
        <span className="text-source text-ink-2">{ONLY_OURS.attribution}</span>
      )}
    </fieldset>
  )
}

/** The two radios' values: `sim` is Só o que temos. */
const ONLY_OURS_ON = 'sim'
type Choice = 'nao' | typeof ONLY_OURS_ON

/** "Tanto faz | Só o que temos", and under Só o que temos its lead, the
 * Casa's services or the picker, then `children` (the step's services and offer
 * types). `asked` is Só o que temos as the form starts with it (on when
 * present), `open` starts it on Só o que temos for another reason (a
 * service already filtered); `sendHousehold` posts the Casa's services
 * with it. Back on Tanto faz, the offer types hidden under it go off and
 * `onAny` takes the rest out, so nothing hidden posts. */
export function OnlyOurs({
  choice,
  asked,
  open = false,
  sendHousehold = false,
  listed = false,
  onAny,
  children,
}: {
  choice: OnlyOursChoice
  asked?: { readonly services?: readonly number[] }
  open?: boolean
  sendHousehold?: boolean
  /** `children` list services of their own: the picker says nothing of a
   * list that did not open. */
  listed?: boolean
  onAny?: () => void
  children?: ReactNode
}) {
  const { household } = choice
  const box = useRef<HTMLDivElement>(null)
  const live = useHydrated()
  const [chosen, setChosen] = useState<Choice>(
    asked !== undefined || open ? ONLY_OURS_ON : 'nao',
  )
  const pick = (next: Choice) => {
    setChosen(next)
    if (next === ONLY_OURS_ON) return
    for (const offer of box.current?.querySelectorAll<HTMLInputElement>(
      'input[name="oferta"]:checked',
    ) ?? [])
      offer.click()
    onAny?.()
  }
  return (
    <div ref={box} className="group/ours flex flex-col gap-lg">
      <Segmented
        label={ONLY_OURS.where}
        name="so-o-que-temos"
        options={[
          { value: 'nao', label: ONLY_OURS.any },
          { value: ONLY_OURS_ON, label: ONLY_OURS.chip },
        ]}
        value={chosen}
        onChange={pick}
      />
      <div
        ref={controlValues({
          servico: sendHousehold
            ? household?.services.map((s) => String(s.id))
            : undefined,
        })}
        hidden={live && chosen !== ONLY_OURS_ON}
        className="hidden flex-col gap-lg group-has-[[name=so-o-que-temos][value=sim]:checked]/ours:flex"
      >
        <p className="text-body-m text-pretty text-fg-2">{ONLY_OURS.lead}</p>
        {household ? (
          <>
            <p className="text-meta text-ink-2">
              {ONLY_OURS.fromHousehold(
                household.services.map(onlyOursNameOf),
                household.name,
              )}
            </p>
          </>
        ) : (
          <Picker
            offered={choice.offered}
            chosen={new Set(asked?.services)}
            listed={listed}
          />
        )}
        {children}
      </div>
    </div>
  )
}
