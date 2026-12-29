import { useEffect, useRef, useState } from 'react'
import { REMOVE_CONTINUE } from '@filmes/finder/remove-continue'
import {
  toWatchFields,
  type ToWatchCard,
  type EpisodeChoice,
  type EpisodeTracking,
  type ToWatchFields,
  type ToWatchView,
} from '@filmes/finder/to-watch'
import {
  afterSheet,
  situationChoices,
  TO_WATCH,
  TO_WATCH_KINDS,
  toWatchFiltered,
  toWatchSorts,
  withoutFilters,
} from '@filmes/finder/to-watch-words'
import {
  TRACKING,
  useEpisodeTracking,
} from '@filmes/finder/use-episode-tracking'
import { NativeSelect, NativeSelectOption } from './shadcn/native-select'
import { resumeHref } from '#/content/continue-watching'
import { titlePath } from '#/content/paths'
import { toWatchHref, toWatchLink } from '#/content/to-watch-link'
import {
  sameRead,
  useCardMarks,
  type CardMarks,
  type CardSends,
} from './card-marks'
import { YOU_BACK } from './dates'
import { AppLink, Button } from './ds/button'
import { buttonClass } from './ds/button-class'
import { CardMenu } from './ds/card-menu'
import { CARD_LINK, FinderCard } from './ds/finder-card'
import { FinderCardSkeleton } from './ds/finder-card-skeleton'
import { Icon } from './ds/icons'
import { EmptyState } from './ds/notice'
import { SegmentedLinks } from './ds/segmented-links'
import { LoadMore, VirtualGrid } from './ds/virtual-grid'
import { DisplayButton } from './explore-header'
import { SocialPage, type MorePages } from './feed'
import { KindRow } from './kind-row'
import { usePosterGrid, usePosterImage } from './poster-grid'

// `/para-ver`, Para ver (#3683, #3539): what she still has to watch, her Minha lista and what she started, in Explorar's
// grid with the page's own filters over it, all in the address. A started title resumes at a press, another opens its
// page, and the ⋯ opens the sheet of every card. A title that is no longer to watch leaves as its sheet closes, never
// before: while it is open, the same button takes it back. So Remover de Continuar assistindo, which the server cannot
// undo, is only sent then.

type ToWatchProps = {
  page: ToWatchView
  fields: ToWatchFields
  /** The filters changed and their page is on its way. */
  pending?: boolean
  onFields: (next: ToWatchFields) => void
  more?: MorePages
  sends?: CardSends
  tracking?: EpisodeTracking
  /** `film` is no longer to watch. */
  onLeave: (film: ToWatchCard) => void
  /** `film` stays, and is no longer a started one. */
  onReadAgain: () => void
  /** Takes it out of Continuar assistindo; true once it did. */
  onRemove: (film: ToWatchCard) => Promise<boolean>
}

export function ToWatchScreen(props: ToWatchProps) {
  const { page, fields, pending = false, onFields } = props
  if (page.total === 0 && !page.aside && !pending && !toWatchFiltered(fields))
    return <NothingToWatch />
  return (
    <SocialPage
      title={TO_WATCH.title}
      back={YOU_BACK}
      wide
      lead={
        // As tall as the count while the next one comes.
        <span aria-live="polite">
          {pending ? '\u00a0' : TO_WATCH.count(page.total)}
        </span>
      }
      aside={
        <DisplayButton
          choices={toWatchSorts(fields)}
          hrefOf={toWatchHref}
          go={onFields}
        />
      }
    >
      <Filters fields={fields} onFields={onFields} />
      {page.computing && (
        <p role="status" className="text-caption text-fg-2">
          {TO_WATCH.computing}
        </p>
      )}
      {pending ? <PendingGrid /> : <Results {...props} />}
    </SocialPage>
  )
}

/** Nothing saved nor started: no filter to choose, and the way to find some. */
function NothingToWatch() {
  const { title, body, explore } = TO_WATCH.empty
  return (
    <SocialPage title={TO_WATCH.title} back={YOU_BACK} wide>
      <EmptyState
        icon="film"
        title={title}
        action={
          <AppLink
            href="/explorar"
            className={buttonClass({ variant: 'secondary' })}
          >
            {explore}
          </AppLink>
        }
      >
        {body}
      </EmptyState>
    </SocialPage>
  )
}

function Filters({
  fields,
  onFields,
}: Pick<ToWatchProps, 'fields' | 'onFields'>) {
  const { tipo, 'sem-tipo': without, ...rest } = fields
  return (
    <div className="flex flex-wrap items-center gap-3">
      <div className="w-full max-w-lg">
        <SegmentedLinks
          scroll
          label={TO_WATCH.situation}
          options={situationChoices(fields).map(({ label, on, next }) => ({
            href: toWatchHref(next),
            label,
            current: on,
          }))}
          go={(href) =>
            onFields(
              toWatchFields(
                Object.fromEntries(new URLSearchParams(href.split('?')[1])),
              ),
            )
          }
        />
      </div>
      <KindRow
        kinds={{
          ...(tipo && { tipo }),
          ...(without && { 'sem-tipo': without }),
        }}
        held={TO_WATCH_KINDS}
        hrefOf={(kinds) => toWatchHref({ ...rest, ...kinds })}
        onKinds={(kinds) => onFields({ ...rest, ...kinds })}
      />
    </div>
  )
}

function PendingGrid() {
  return (
    <div aria-busy="true" className="poster-grid">
      {Array.from({ length: 9 }, (_, i) => (
        <FinderCardSkeleton key={i} />
      ))}
    </div>
  )
}

const itemId = (index: number) => `para-ver-${index}`

/** A moved card keeps focus on its menu. A replacement starts at its link. */
function focusCard(
  results: HTMLDivElement | null,
  place: number,
  moved: boolean,
) {
  if (!results) return
  const card = results.querySelector(`#${itemId(place)}`)
  if (moved) {
    const menu = card?.querySelector<HTMLElement>(
      'button[aria-haspopup="dialog"]',
    )
    if (menu) return menu.focus()
  }
  const link = card?.querySelector('a') ?? results.querySelector('a')
  link?.focus({ preventScroll: true })
}

/** The focus goes to the card that took the place of the one that left, or
 * to the last; to the way out when none is left. */
function useFocusAfter(films: readonly ToWatchCard[]) {
  const results = useRef<HTMLDivElement>(null)
  const left = useRef<{ id: string; index: number; episode?: string } | null>(
    null,
  )
  useEffect(() => {
    if (!left.current) return
    const { id, index } = left.current
    const own = films.findIndex((film) => film.id === id)
    if (own === index && own >= 0) {
      if (films[own]?.episode?.episode !== left.current.episode)
        left.current = null
      return
    }
    left.current = null
    const place = own < 0 ? Math.min(index, films.length - 1) : own
    focusCard(results.current, place, own >= 0)
  }, [films])
  return {
    results,
    leaving: ({ id, episode }: ToWatchCard) => {
      left.current = {
        id,
        episode: episode?.episode,
        index: films.findIndex((film) => film.id === id),
      }
    },
  }
}

function Results(props: ToWatchProps) {
  const { page, fields, onFields, more, onLeave, onReadAgain, onRemove } = props
  const { results, leaving } = useFocusAfter(page.films)
  const [failed, setFailed] = useState(false)
  function handleGone(film: ToWatchCard, then: 'leaves' | 'read') {
    leaving(film)
    if (then === 'read') return onReadAgain()
    onLeave(film)
  }
  async function handleRemove(film: ToWatchCard) {
    const done = await onRemove(film)
    setFailed(!done)
    return done
  }
  return (
    <div ref={results} className="flex flex-col gap-4">
      {failed && (
        <p role="alert" className="text-body-m text-fg">
          {REMOVE_CONTINUE.failed}
        </p>
      )}
      {page.total === 0 ? (
        <NoneLeft fields={fields} onFields={onFields} />
      ) : (
        <Posters {...props} onGone={handleGone} onRemove={handleRemove} />
      )}
      {page.next && more && (
        <LoadMore
          loading={more.loading}
          failed={more.failed}
          words={TO_WATCH.pages}
          onMore={more.more}
        />
      )}
    </div>
  )
}

function Posters({
  page,
  fields,
  more,
  sends,
  tracking,
  onGone,
  onRemove,
}: Pick<ToWatchProps, 'page' | 'fields' | 'more' | 'sends' | 'tracking'> &
  Pick<PosterProps, 'onGone' | 'onRemove'>) {
  const marks = useCardMarks(sends, sameRead)
  const grid = usePosterGrid()
  // The page is read again while the Notas previstas are computed: with a sheet
  // open, its card stays (Desfazer is in it).
  const [held, setHeld] = useState<readonly ToWatchCard[]>()
  return (
    <VirtualGrid
      items={held ?? page.films}
      keyOf={(film) => film.id}
      {...grid}
      onEnd={page.next && !more?.failed ? more?.more : undefined}
      label={TO_WATCH.title}
      className="poster-grid relative"
      itemId={itemId}
      renderItem={(film, i) => (
        <ToWatchPoster
          film={film}
          fields={fields}
          priority={i < 3}
          tracking={tracking}
          marks={marks}
          onGone={onGone}
          onRemove={onRemove}
          onSheet={(open) => setHeld(open ? page.films : undefined)}
        />
      )}
    />
  )
}

function NoneLeft({
  fields,
  onFields,
}: Pick<ToWatchProps, 'fields' | 'onFields'>) {
  const { title, body, clear } = TO_WATCH.filtered
  const every = withoutFilters(fields)
  return (
    <EmptyState
      icon="filter"
      title={title}
      action={
        <AppLink
          href={toWatchHref(every)}
          onClick={(event) => {
            if (event.metaKey || event.ctrlKey || event.shiftKey) return
            event.preventDefault()
            onFields(every)
          }}
          className={buttonClass({ variant: 'secondary' })}
        >
          {clear}
        </AppLink>
      }
    >
      {body}
    </EmptyState>
  )
}

type PosterProps = {
  film: ToWatchCard
  fields: ToWatchFields
  priority: boolean
  tracking?: EpisodeTracking
  marks: CardMarks | undefined
  onGone: (film: ToWatchCard, then: 'leaves' | 'read') => void
  onRemove: (film: ToWatchCard) => Promise<boolean>
  onSheet: (open: boolean) => void
}

/** Whether she asked, in the open sheet of `film`, to take it out of Continuar
 * assistindo. It is sent as the sheet closes, or as the page goes with the
 * sheet open: Back, or a link in it. */
function useRemoval(film: ToWatchCard, onRemove: PosterProps['onRemove']) {
  const [asked, setAsked] = useState(false)
  const waiting = useRef<(() => void) | null>(null)
  useEffect(() => {
    const leave = () => {
      waiting.current?.()
      waiting.current = null
      // The browser may bring this page back from its memory.
      setAsked(false)
    }
    addEventListener('pagehide', leave)
    return () => {
      removeEventListener('pagehide', leave)
      leave()
    }
  }, [])
  return {
    asked,
    toggle: () => {
      waiting.current = asked ? null : () => void onRemove(film)
      setAsked(!asked)
    },
    /** True once the server took it out. */
    send: () => {
      waiting.current = null
      setAsked(false)
      return onRemove(film)
    },
  }
}

/** The sheet of `film`, and what becomes of the card once it closes. */
function useCardSheet({
  film,
  fields,
  marks,
  onGone,
  onRemove,
  onSheet,
}: Omit<PosterProps, 'priority'>) {
  const [open, setOpen] = useState(false)
  const card = marks?.film(film) ?? film
  const menu = marks?.menu(film)
  const next = (removed: boolean) =>
    afterSheet(
      film,
      {
        seen: menu?.onUndo !== undefined && card.seen != null,
        watchlist: card.watchlist,
        removed,
      },
      fields,
    )
  const told = useRef(false)
  const { asked, toggle, send } = useRemoval(film, onRemove)
  async function handleRemoval() {
    if (!(await send())) return
    const then = next(true)
    if (then === 'stays' || told.current) return
    told.current = then === 'leaves'
    onGone(film, then)
  }
  // Said in the sheet, or by an answer that came once it was closed.
  const leaves = !open && !asked && next(false) === 'leaves'
  useEffect(() => {
    if (!leaves || told.current) return
    told.current = true
    onGone(film, 'leaves')
  }, [leaves, film, onGone])
  return {
    card,
    menu,
    asked,
    toggle,
    onOpenChange: (now: boolean) => {
      setOpen(now)
      onSheet(now)
      if (!now && asked) void handleRemoval()
    },
  }
}

function ToWatchPoster(props: PosterProps) {
  const { film, priority, tracking } = props
  const sizes = usePosterImage()
  const { card, menu, asked, toggle, onOpenChange } = useCardSheet(props)
  return (
    <CardMenu
      film={card}
      row={film.started ? 'continuar' : 'explorar'}
      href={titlePath(film.id, film.kind ?? 'film')}
      playHref={resumeHref(film)}
      marks={menu}
      onOpenChange={onOpenChange}
      episodes={(close) =>
        film.started &&
        film.kind === 'show' &&
        film.episode &&
        tracking && (
          <EpisodeActions
            show={film.id}
            next={film.episode}
            tracking={tracking}
            saved={() => {
              close()
              props.onGone(film, 'read')
            }}
          />
        )
      }
      actions={
        film.started && film.household
          ? () => (
              <Button
                type="button"
                variant="choice"
                className="min-h-12"
                aria-pressed={asked}
                onClick={toggle}
              >
                {asked && <Icon name="check" size={18} />}
                {REMOVE_CONTINUE.remove}
              </Button>
            )
          : undefined
      }
    >
      <AppLink
        {...toWatchLink(card)}
        data-card-title={film.title}
        className={CARD_LINK}
      >
        <FinderCard menu film={card} priority={priority} sizes={sizes} />
      </AppLink>
    </CardMenu>
  )
}

function EpisodeActions({
  show,
  next,
  tracking,
  saved,
}: {
  show: string
  next: EpisodeChoice
  tracking: EpisodeTracking
  saved: () => void
}) {
  const { choices, selected, select, busy, error, run, one } =
    useEpisodeTracking(show, next, tracking, saved)
  return (
    <>
      <Button
        type="button"
        variant="choice"
        disabled={!!busy}
        onClick={() => void run('one')}
      >
        {one}
      </Button>
      {choices ? (
        <>
          <label className="flex flex-col gap-2">
            {TRACKING.last}
            <NativeSelect
              value={selected}
              onChange={(event) => select(event.target.value)}
              disabled={!!busy}
            >
              {choices.map(({ episode, code, title }) => (
                <NativeSelectOption key={episode} value={episode}>
                  {code} · {title}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
          <Button
            type="button"
            disabled={!!busy}
            onClick={() => void run('through')}
          >
            {TRACKING.through}
          </Button>
        </>
      ) : (
        <Button
          type="button"
          variant="choice"
          disabled={!!busy}
          onClick={() => void run('pick')}
        >
          {TRACKING.pick}
        </Button>
      )}
      {busy && <p role="status">{busy}</p>}
      {error && <p role="alert">{error}</p>}
    </>
  )
}
