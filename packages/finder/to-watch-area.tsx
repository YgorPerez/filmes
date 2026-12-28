// Para ver [to watch] on the phone and the TV (#3684, #3539): what is left for her to watch, her list and what she
// stopped, in Explorar's cards. The titles are `to-watch-list.ts`'s; the page that wires it is `to-watch-screen.tsx`.
import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react'
import { View } from 'react-native'
import { Choice } from './access'
import { listRead } from './app-openings'
import { BlockList } from './block-list'
import { blocksOf, type Block } from './blocks'
import { CardMenu, type Hold } from './card-menu'
import type { CardMarks } from './card-marks'
import { TitleCard } from './cinema'
import { usePredictionRetry } from './discovery'
import { Seat } from './explore-chips'
import { EXPLORE_WORDS } from './explore-words'
import { KindSeats } from './kind-seats'
import type { ViewNode } from './native-refs'
import { NotOpened } from './not-opened'
import { BackLink, PageTitle, SectionTitle } from './page-parts'
import { ResultsSkeleton } from './page-skeleton'
import type { PosterSize } from './poster-size'
import { Failed, useVisit } from './social-parts'
import { theme } from './theme'
import { cardLabel } from './title-card'
import { TRACKING, useEpisodeTracking } from './use-episode-tracking'
import type {
  EpisodeTracking,
  EpisodeChoice,
  ToWatchCard,
  ToWatchFields,
} from './to-watch'
import {
  OPENING,
  shownToWatch,
  TO_WATCH_ROW,
  type ReadToWatch,
  type ToWatchList,
} from './to-watch-list'
import {
  situationChoices,
  TO_WATCH,
  toWatchFiltered,
  toWatchSorts,
  withoutFilters,
  TO_WATCH_KINDS,
} from './to-watch-words'
import { landFocus } from './tv-focus'
import { Button } from './ui/button'
import { Dialog, DialogContent } from './ui/dialog'
import { Text } from './ui/text'
import { posterGrid } from './viewport'

/** The lines of posters in a block. */
const LINES = 3
/** The room of a card's words under its poster. */
const CAPTION = 60

type Sheet = {
  open: (film: ToWatchCard) => void
  play: (film: ToWatchCard) => void
  /** Whether this Casa has where she stopped. */
  resumes: (film: ToWatchCard) => boolean
  /** Takes it out of Continuar assistindo. */
  remove: (film: ToWatchCard) => void
}

type Actions = {
  tracking?: EpisodeTracking
  saved?: (show: string) => Promise<void>
  /** Resumes a title she stopped here, and opens the page of any other. */
  press: (film: ToWatchCard) => void
  /** What a card's sheet does; none on a phone in no Casa, where nothing
   * plays. */
  sheet?: Sheet
}

/** A title as the sheet offers it: one she stopped in another Casa starts over
 * here. */
function offered(film: ToWatchCard, resumes: boolean): ToWatchCard {
  if (resumes) return film
  const { position: _, episode: __, progress: ___, ...rest } = film
  return rest
}

/** Whether she asked, in the open sheet of a card, to take it out of Continuar
 * assistindo. The server cannot undo it, so it goes as the sheet closes, or as
 * the page goes with it open, and until then the same button takes it back. */
function useRemoval(remove: () => void) {
  const [asked, setAsked] = useState(false)
  const waiting = useRef<(() => void) | undefined>(undefined)
  const send = useCallback(() => {
    const go = waiting.current
    waiting.current = undefined
    go?.()
  }, [])
  useEffect(() => send, [send])
  return {
    asked,
    toggle: () => {
      waiting.current = asked ? undefined : remove
      setAsked(!asked)
    },
    closed: () => {
      setAsked(false)
      send()
    },
  }
}

const Card = memo(function Card({
  film,
  index,
  list,
  marks,
  tv,
  width,
  caption,
  preferred,
  landed,
  actions,
}: {
  film: ToWatchCard
  index: number
  list: ToWatchList
  marks?: CardMarks
  tv: boolean
  width: number
  caption: boolean
  preferred: boolean
  landed: () => void
  actions: Actions
}) {
  const card = (hold?: Hold) => (
    <Choice
      {...hold}
      card
      width={width}
      preferred={preferred}
      accessibilityLabel={cardLabel(film)}
      onFocus={() => {
        list.place(film.id, index)
        landed()
      }}
      onPress={() => actions.press(film)}
    >
      <TitleCard film={film} caption={caption} lettering />
    </Choice>
  )
  const { sheet, tracking } = actions
  const removal = useRemoval(() => sheet?.remove(film))
  const next = film.started && film.kind === 'show' && film.episode
  if (!sheet && !(next && tracking)) return card()
  const resumes = !!sheet?.resumes(film)
  return (
    <CardMenu
      film={offered(film, resumes)}
      row={TO_WATCH_ROW}
      marks={marks}
      tv={tv}
      dots={caption}
      select={() => (sheet?.open ?? actions.press)(film)}
      resume={sheet && (() => sheet.play(film))}
      episodes={
        next && tracking
          ? (close) => (
              <EpisodeActions
                show={film.id}
                next={next}
                tracking={tracking}
                saved={() => {
                  close()
                  void Promise.resolve(actions.saved?.(film.id)).then(() =>
                    list.renew(),
                  )
                }}
              />
            )
          : undefined
      }
      remove={resumes ? removal.toggle : undefined}
      removing={removal.asked}
      sheet={(open) => {
        list.sheet(open ? film.id : undefined)
        if (!open) removal.closed()
      }}
    >
      {card}
    </CardMenu>
  )
})

/** Her titles, a few lines at a time: only the ones near the screen are
 * drawn. */
function Grid({
  films,
  landing,
  reachEnd,
  width,
  television,
  posterSize,
  ...card
}: {
  films: readonly ToWatchCard[]
  landing: string | undefined
  reachEnd: () => void
  width: number
  television: boolean
  posterSize: PosterSize
  list: ToWatchList
  marks?: CardMarks
  landed: () => void
  actions: Actions
}) {
  const { actions, landed, list, marks } = card
  const { columns, cardWidth, posters } = posterGrid(
    width,
    television,
    posterSize,
  )
  const size = columns * LINES
  const blocks = useMemo(() => blocksOf(films, size), [films, size])
  const line = cardWidth * 1.5 + (posters ? 0 : CAPTION) + theme.spacing.group
  const roomOf = useCallback(
    (block: Block<ToWatchCard>) =>
      Math.ceil(block.items.length / columns) * line,
    [columns, line],
  )
  const draw = useCallback(
    (block: Block<ToWatchCard>) => (
      <View className="flex-row flex-wrap gap-3 pb-3">
        {block.items.map((film, i) => (
          <Card
            key={film.id}
            film={film}
            index={Number(block.key) * size + i}
            list={list}
            marks={marks}
            tv={television}
            width={cardWidth}
            caption={!posters}
            preferred={film.id === landing}
            landed={landed}
            actions={actions}
          />
        ))}
      </View>
    ),
    [
      actions,
      cardWidth,
      landed,
      landing,
      list,
      marks,
      posters,
      size,
      television,
    ],
  )
  const at = films.findIndex(({ id }) => id === landing)
  return (
    <BlockList
      // Another number of columns is another set of blocks.
      key={columns}
      blocks={blocks}
      roomOf={roomOf}
      draw={draw}
      reachEnd={reachEnd}
      landing={at < 0 ? undefined : Math.floor(at / size)}
    />
  )
}

/** The order on, beside the kinds, and the four of them in a sheet. */
function OrderChip({
  fields,
  television,
  choose,
}: {
  fields: ToWatchFields
  television: boolean
  choose: (next: ToWatchFields) => void
}) {
  const [open, setOpen] = useState(false)
  const chip = useRef<ViewNode>(null)
  const sorts = toWatchSorts(fields)
  const now = sorts.find(({ on }) => on) ?? sorts[0]
  function close() {
    setOpen(false)
    landFocus(television, chip.current)
  }
  if (!now) return null
  return (
    <>
      <Button
        ref={chip}
        size="seat"
        focusable
        selected={now !== sorts[0]}
        accessibilityLabel={EXPLORE_WORDS.sortBy(now.label)}
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen(true)}
      >
        <Text>{'↑↓' + (television ? ' ' + now.label : '')}</Text>
      </Button>
      <Dialog open={open} onOpenChange={(next) => next || close()}>
        <DialogContent side={television ? 'center' : 'bottom'}>
          <View className="gap-3 p-4">
            <Text accessibilityRole="header" className="text-title-m text-fg">
              {EXPLORE_WORDS.sort}
            </Text>
            {sorts.map(({ key, label, on, next }) => (
              <Button
                key={key}
                focusable
                selected={on}
                accessibilityState={{ selected: on }}
                hasTVPreferredFocus={on && television}
                onPress={() => {
                  close()
                  if (!on) choose(next)
                }}
              >
                <Text>{(on ? '✓ ' : '') + label}</Text>
              </Button>
            ))}
          </View>
        </DialogContent>
      </Dialog>
    </>
  )
}

/** What to show, the kinds and the order, over the cards. */
function Filters({
  fields,
  television,
  choose,
}: {
  fields: ToWatchFields
  television: boolean
  choose: (next: ToWatchFields) => void
}) {
  const { situacao, ordem, ...kinds } = fields
  return (
    <View className="flex-row flex-wrap items-center gap-x-4 gap-y-3">
      <View
        accessibilityLabel={TO_WATCH.situation}
        // Five of them take more than a line of a phone.
        className="max-w-full flex-row flex-wrap gap-2"
      >
        {situationChoices(fields).map(({ key, label, on, next }) => (
          <Seat
            key={key}
            label={label}
            selected={on}
            onPress={() => {
              if (!on) choose(next)
            }}
          >
            {label}
          </Seat>
        ))}
      </View>
      <View className="max-w-full flex-row flex-wrap items-center gap-2">
        <KindSeats
          kinds={kinds}
          held={TO_WATCH_KINDS}
          go={(next) =>
            choose({
              ...next,
              ...(situacao && { situacao }),
              ...(ordem && { ordem }),
            })
          }
        />
        <OrderChip fields={fields} television={television} choose={choose} />
      </View>
    </View>
  )
}

/** No title: how one gets here, or the way out of the filters. */
function Nothing({
  filtered,
  aside,
  preferred,
  explore,
  clear,
}: {
  filtered: boolean
  /** She has séries under Pausadas or Larguei. */
  aside: boolean
  preferred: boolean
  explore: () => void
  clear: () => void
}) {
  const { title, body } = filtered ? TO_WATCH.filtered : TO_WATCH.empty
  return (
    <View className="items-start gap-3 pt-4">
      <SectionTitle>{title}</SectionTitle>
      <Text className="text-body-l text-fg-2">
        {!filtered && aside ? TO_WATCH.onlyAside : body}
      </Text>
      <Button
        // Another button: the one she pressed goes with its titles.
        key={String(filtered)}
        variant="primary"
        focusable
        hasTVPreferredFocus={preferred}
        onPress={filtered ? clear : explore}
      >
        <Text>
          {filtered ? TO_WATCH.filtered.clear : TO_WATCH.empty.explore}
        </Text>
      </Button>
    </View>
  )
}

export function ToWatchArea({
  list,
  owner,
  read,
  visit,
  marks,
  television,
  width,
  posterSize,
  actions,
  explore,
  back,
  from = 'Você',
}: {
  list: ToWatchList
  /** Whose titles: the page of another profile shows nothing of the last. */
  owner: string
  read: ReadToWatch
  /** Another each time she is back on the page. */
  visit?: number
  marks?: CardMarks
  television: boolean
  width: number
  posterSize: PosterSize
  actions: Actions
  explore: () => void
  /** To Você, on the phone; the TV has its menu and Back. */
  back?: () => void
  /** What `back` goes to. */
  from?: string
}) {
  const kept = useSyncExternalStore(list.listen, list.now)
  const state = kept.owner === owner ? kept : OPENING
  const { fields, landing, view } = state
  const { films, total, changed } = useMemo(
    () => shownToWatch(state, marks),
    [state, marks],
  )
  useEffect(() => listRead(list.open(owner, read)), [list, owner, read])
  useVisit(visit, () => void list.renew())
  // The server says how the page is after what she did in a sheet.
  useEffect(() => {
    if (changed) void list.renew(changed.split(' '))
  }, [changed, list])
  const renew = useCallback(() => list.renew(), [list])
  usePredictionRetry(!!view?.computing, renew)
  useEffect(() => list.follow(films), [films, list])
  useEffect(() => () => list.leave(), [list])
  const target =
    landing && (films.find(({ id }) => id === landing.id) ?? films[0])?.id
  // Another one after each answer: the end she is still near calls the next.
  const reachEnd = useCallback(() => {
    if (state.view?.next) void list.next()
  }, [list, state])
  function choose(next: ToWatchFields, leaves = false) {
    listRead(list.choose(next, leaves))
  }
  const again = () => void list.again()
  const filtered = toWatchFiltered(fields)
  if (state.failed && !filtered && !fields.ordem)
    return <NotOpened again={again} />
  const { columns, cardWidth } = posterGrid(width, television, posterSize)
  return (
    <>
      {back && <BackLink label={from} preferred={false} onPress={back} />}
      <PageTitle>{TO_WATCH.title}</PageTitle>
      {/* The remote on them is on no card. */}
      <View className="gap-2" onFocus={() => list.place()}>
        <Filters fields={fields} television={television} choose={choose} />
        <Text
          accessibilityLiveRegion="polite"
          className="min-h-5 text-body-m text-fg-2"
        >
          {view ? TO_WATCH.count(total) : ''}
        </Text>
      </View>
      {view?.computing && (
        <Text className="text-body-m text-fg-2">{TO_WATCH.computing}</Text>
      )}
      {state.failed ? (
        <NotOpened again={again} />
      ) : films.length ? (
        <Grid
          films={films}
          landing={target}
          landed={list.landed}
          reachEnd={reachEnd}
          width={width}
          television={television}
          posterSize={posterSize}
          list={list}
          marks={marks}
          actions={actions}
        />
      ) : view && total === 0 ? (
        <Nothing
          filtered={filtered}
          aside={!!view.aside}
          preferred={!!landing}
          explore={explore}
          clear={() => choose(withoutFilters(fields), true)}
        />
      ) : (
        <ResultsSkeleton poster={cardWidth} count={3 * columns} />
      )}
      {state.more === 'busy' && (
        <Text
          accessibilityLiveRegion="polite"
          className="text-body-m text-fg-2"
        >
          {TO_WATCH.pages.loading}
        </Text>
      )}
      {state.more === 'failed' && (
        <View className="items-start gap-2">
          <Failed>{TO_WATCH.pages.failed}</Failed>
          <Button focusable onPress={() => void list.next(true)}>
            <Text>{TO_WATCH.pages.more}</Text>
          </Button>
        </View>
      )}
    </>
  )
}

/** Keep the remote on a stable set of controls, even for shows with thousands of episodes. */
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
  const index = choices?.findIndex((item) => item.episode === selected) ?? -1
  const current = choices?.[index]
  const previous = choices?.[index - 1]
  const following = choices?.[index + 1]
  return (
    <>
      <Button focusable disabled={!!busy} onPress={() => void run('one')}>
        <Text>{one}</Text>
      </Button>
      <Button
        focusable
        disabled={!!busy}
        accessibilityState={{ expanded: !!choices }}
        onPress={() => void run('pick')}
      >
        <Text>{TRACKING.pick}</Text>
      </Button>
      {current && (
        <>
          <Text
            accessibilityLiveRegion="polite"
            className="text-body-m text-fg"
          >
            {TRACKING.last} · {current.code} · {current.title}
          </Text>
          <View className="flex-row gap-2">
            <Button
              className="flex-1"
              focusable
              disabled={!previous || !!busy}
              onPress={() => previous && select(previous.episode)}
            >
              <Text>Anterior</Text>
            </Button>
            <Button
              className="flex-1"
              focusable
              disabled={!following || !!busy}
              onPress={() => following && select(following.episode)}
            >
              <Text>Próximo</Text>
            </Button>
          </View>
          <Button
            focusable
            disabled={!!busy}
            onPress={() => void run('through')}
          >
            <Text>{TRACKING.through}</Text>
          </Button>
        </>
      )}
      {(busy || error) && (
        <Text accessibilityLiveRegion="polite" className="text-body-m text-fg">
          {busy ?? error}
        </Text>
      )}
    </>
  )
}
