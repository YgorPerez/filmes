// A card and its menu on the phone and the TV (#2940, #2968), as the site's
// (`frontend/src/ui/ds/card-menu.tsx`): the ⋯ beside the title and a long
// press on the card open one sheet, named by the film. On the TV it is OK held
// alone, with no ⋯ (#3423). The sheet plays, marks Já vi, rates and lists
// without leaving the page, then opens the details.
import { titleLine } from './title-card'
import { createContext, use, useState, type ReactNode } from 'react'
import {
  Linking,
  Pressable,
  ScrollView,
  View,
  type PressableProps,
} from 'react-native'
import { announceTrouble, TRY_AGAIN, type Told } from './announce'
import type { CardMarks } from './card-marks'
import { sayAside, ShowStates, type AsideRow } from './show-states'
import { CARD_MENU, importedFrom } from './card-menu-words'
import { reportFailure } from './failure-report'
import { RING } from './focus-ring'
import { useTrailerOf, type TrailerSwitch } from './hero-trailer'
import { HOLD_OK } from './hold-hint'
import { cardActions } from './home'
import type { ViewNode } from './native-refs'
import { useColors } from './palette'
import { PlayLabel } from './play-action'
import { NEW_LIST } from './new-list-words'
import { NewListForm } from './new-list'
import { REMOVE_CONTINUE } from './remove-continue'
import type { Film } from './screens'
import { StarScale } from './star-scale'
import { theme } from './theme'
import { TITLE_PAGE } from './title-page'
import { TRAILER_PLAY } from './trailer'
import { landFocus } from './tv-focus'
import { Button } from './ui/button'
import { Dialog, DialogContent } from './ui/dialog'
import { Text } from './ui/text'
import { useHere } from './use-here'
import { HoldHintContext } from './use-hold-hint'
import { PageFrameContext } from './use-landing'

/** What the card takes to open its menu, and to have the focus back. On the
 * TV, what tells a screen reader of it too: there the card is the one way. */
export type Hold = {
  ref: (node: ViewNode | null) => void
  onLongPress: () => void
} & Pick<
  PressableProps,
  'accessibilityHint' | 'accessibilityActions' | 'onAccessibilityAction'
>

/** Whether the ⋯ stands beside the title of the card in it. */
export const DotsBeside = createContext(false)

/** A screen reader's own long press, which reaches no key and no touch. */
const LONG_PRESS = [{ name: 'longpress' }]

type CardMenuProps = {
  film: Film
  row: string
  tv: boolean
  /** Four posters a line have no caption for the ⋯ (#2942): the long press,
   * which a screen reader offers too, is the way in. The TV never has it. */
  dots?: boolean
  select: () => void
  resume?: () => void
  episodes?: (close: () => void) => ReactNode
  /** Takes it out of Continuar assistindo, on that shelf alone (#3464). */
  remove?: () => void
  /** On a page that takes it out as the sheet closes, whether she asked it:
   * the same button takes it back. Without it, a press closes the sheet. */
  removing?: boolean
  /** On Continuar assistindo, which a série leaves as she says it is Pausado
   * or Larguei (#4230). */
  asideRow?: AsideRow
  /** None for a profile that cannot mark. */
  marks?: CardMarks
  /** The trailer in the TV's open card, which has no button (#3421). */
  trailers?: TrailerSwitch
  /** Its sheet opened or closed, for a page a card may leave (#3684). */
  sheet?: (open: boolean) => void
  /** The card. */
  children: (hold: Hold) => ReactNode
}

/** The two pieces that open the sheet, and which did: it has the focus
 * back. */
function openers() {
  const nodes: Record<'card' | 'dots', ViewNode | null> = {
    card: null,
    dots: null,
  }
  let last: keyof typeof nodes = 'dots'
  return {
    card: (node: ViewNode | null) => {
      nodes.card = node
    },
    dots: (node: ViewNode | null) => {
      nodes.dots = node
    },
    by: (piece: keyof typeof nodes) => {
      last = piece
    },
    node: () => nodes[last],
  }
}

export function CardMenu({
  dots = true,
  sheet,
  children,
  ...menu
}: CardMenuProps) {
  const { film, tv } = menu
  const beside = dots && !tv
  const { held: heldOk } = use(HoldHintContext)
  const [opener] = useState(openers)
  const [open, setOpen] = useState(false)
  const openFrom = (piece: 'card' | 'dots') => () => {
    opener.by(piece)
    setOpen(true)
    sheet?.(true)
  }
  const hold = () => {
    heldOk()
    openFrom('card')()
  }
  /** Back on what opened it, as the remote left it. */
  function close() {
    setOpen(false)
    sheet?.(false)
    landFocus(tv, opener.node())
  }
  const more = (
    <Pressable
      ref={(node: ViewNode | null) => opener.dots(node)}
      accessibilityRole="button"
      accessibilityLabel={CARD_MENU.options(titleLine(film))}
      accessibilityState={{ expanded: open }}
      onPress={openFrom('dots')}
      // The dots stand on the title's line and end where the poster does.
      className={
        RING +
        ' min-h-11 w-11 flex-1 items-center self-end rounded-sm pt-[3px] pl-3'
      }
    >
      <More bare />
    </Pressable>
  )
  const held = children({
    ref: opener.card,
    onLongPress: hold,
    ...(tv && {
      accessibilityHint: HOLD_OK,
      accessibilityActions: LONG_PRESS,
      onAccessibilityAction: hold,
    }),
  })
  return (
    <View className={tv ? undefined : 'pb-1'}>
      <DotsBeside value={beside}>{held}</DotsBeside>
      {beside && (
        // Over the card, a button of its own: the room of the poster, then
        // the ⋯ as tall as the caption and clear of the picture.
        <View
          className="absolute inset-0 pt-1.5"
          style={{ pointerEvents: 'box-none' }}
        >
          <View className="px-1.5" style={{ pointerEvents: 'none' }}>
            <View
              className={
                menu.row === 'continuar' ? 'aspect-[16/9]' : 'aspect-[2/3]'
              }
            />
          </View>
          {more}
        </View>
      )}
      <Dialog open={open} onOpenChange={(next) => next || close()}>
        <DialogContent side={tv ? 'center' : 'bottom'}>
          {/* The sheet has a scroll of its own, not the page's. */}
          <PageFrameContext value={null}>
            <Options {...menu} close={close} />
          </PageFrameContext>
        </DialogContent>
      </Dialog>
    </View>
  )
}

/** The "more" of a title card, `bare` beside its title, and of a vote, on a
 * disc: three drawn dots inside the target of the button around them. */
export function More({ bare = false }: { bare?: boolean }) {
  const colors = useColors()
  return (
    <View
      className={
        'flex-row items-center justify-center gap-[3px] rounded-full ' +
        (bare ? 'size-5' : 'size-8')
      }
      // Over a poster: the dark room's, in the light theme too.
      style={!bare && { backgroundColor: theme.color.canvas }}
    >
      {[0, 1, 2].map((dot) => (
        <View
          key={dot}
          className="size-1 rounded-full"
          style={{ backgroundColor: bare ? colors.fg2 : theme.color.fg }}
        />
      ))}
    </View>
  )
}

type OptionsProps = Omit<CardMenuProps, 'dots' | 'sheet' | 'children'> & {
  close: () => void
}

function Options({
  film,
  row,
  tv,
  select,
  resume,
  episodes,
  remove,
  removing,
  asideRow,
  marks,
  trailers,
  close,
}: OptionsProps) {
  const actions = cardActions(film, row)
  const simkl = film.airing?.simkl
  const trailer = useTrailerOf(film.id, trailers)
  const undo = marks?.undo(film)
  const { busy, notice, retry, say, tell } = useSay(film.title)
  const [listing, setListing] = useState(false)
  const leave = (go: () => void) => () => {
    close()
    go()
  }
  const { newList } = marks ?? {}
  if (listing && newList)
    return (
      <ScrollView
        className="grow-0"
        keyboardShouldPersistTaps="handled"
        contentContainerClassName="gap-3 p-4"
      >
        <Text accessibilityRole="header" className="text-title-m text-fg">
          {NEW_LIST.title}
        </Text>
        <NewListForm
          hint={NEW_LIST.starts(film.title)}
          television={tv}
          create={async (title) => {
            const made = await newList(film, title)
            setListing(false)
            say(() => Promise.resolve(made))
          }}
        />
        <Button
          variant="quiet"
          focusable
          className="items-center"
          onPress={() => setListing(false)}
        >
          <Text>{NEW_LIST.back}</Text>
        </Button>
      </ScrollView>
    )
  return (
    <ScrollView className="grow-0" contentContainerClassName="gap-3 p-4">
      {/* Desfazer comes and goes here without moving what she is on. */}
      <View className="min-h-12 flex-row items-center gap-3">
        <Text
          accessibilityRole="header"
          numberOfLines={2}
          className="flex-1 text-title-m text-fg"
        >
          {titleLine(film)}
        </Text>
        {undo && (
          <Button variant="quiet" focusable onPress={() => tell(undo())}>
            <Text>{CARD_MENU.undo}</Text>
          </Button>
        )}
      </View>
      {actions.play && resume && (
        <Button
          variant="primary"
          focusable
          hasTVPreferredFocus={tv}
          onPress={leave(resume)}
        >
          <PlayLabel>{actions.play}</PlayLabel>
        </Button>
      )}
      {episodes?.(close)}
      {marks && (
        <Marks
          film={film}
          row={row}
          marks={marks}
          busy={busy}
          say={say}
          tell={tell}
          first={tv && !actions.play}
          newList={newList && (() => setListing(true))}
        />
      )}
      {marks && film.kind === 'show' && (
        <ShowStates
          // What is on Continuar assistindo is neither.
          now={asideRow ? null : marks.aside(film)}
          choose={(state) => {
            if (!asideRow) return tell(marks.putAside(film, state))
            close()
            sayAside({ marks, film, state, before: null, ...asideRow })
          }}
        />
      )}
      <Text
        accessibilityLiveRegion="polite"
        className={'text-body-m text-fg-2 ' + (notice ? '' : 'hidden')}
      >
        {notice}
      </Text>
      {retry && (
        <Button focusable onPress={() => tell(retry())}>
          <Text>{TRY_AGAIN}</Text>
        </Button>
      )}
      <Button
        focusable
        hasTVPreferredFocus={tv && !actions.play && !marks}
        onPress={leave(select)}
      >
        <Text>{actions.details}</Text>
      </Button>
      {simkl && (
        <Button
          focusable
          onPress={() =>
            tell(
              Linking.openURL(simkl).then(
                () => ({ notice: '' }),
                (error: unknown) => {
                  reportFailure({ operation: 'action', error })
                  return { notice: 'Não foi possível abrir o link.' }
                },
              ),
            )
          }
        >
          <Text>Simkl</Text>
        </Button>
      )}
      {remove && (
        <Button
          focusable
          selected={removing}
          accessibilityState={{ selected: removing }}
          onPress={removing === undefined ? leave(remove) : remove}
        >
          <Text>{(removing ? '✓ ' : '') + REMOVE_CONTINUE.remove}</Text>
        </Button>
      )}
      {/* The last: it may come with the sheet open, and moves nothing. */}
      {trailer && (
        <Button focusable onPress={trailer.toggle}>
          <Text>{trailer.stopped ? TRAILER_PLAY.on : TRAILER_PLAY.off}</Text>
        </Button>
      )}
      {/* The TV has Back. */}
      {!tv && (
        <Button
          variant="quiet"
          focusable
          className="items-center"
          onPress={close}
        >
          <Text>{CARD_MENU.close}</Text>
        </Button>
      )}
    </ScrollView>
  )
}

/** What the site said of her last mark. Minha lista waits for its answer, one
 * at a time (`say`); her Já vi and her Nota show at once (`tell`), and with
 * the sheet closed the foot of the screen says what went wrong. */
function useSay(title: string) {
  const here = useHere()
  const [status, set] = useState<{ busy?: boolean } & Partial<Told>>({})
  return {
    ...status,
    say: (send: () => Promise<string>) => {
      if (status.busy) return
      set({ notice: status.notice, busy: true })
      void send()
        .catch(() => TITLE_PAGE.failed)
        .then((notice) => set({ notice }))
    },
    tell: (asked: Promise<Told>) => {
      set(({ busy }) => ({ busy }))
      void asked.then((told) => {
        if (!here.current) return announceTrouble(title, told)
        if (told.notice) set(({ busy }) => ({ busy, ...told }))
      })
    },
  }
}

/** Já vi, her stars and Minha lista: each answers in place. */
function Marks({
  film,
  row,
  marks,
  busy,
  say,
  tell,
  first,
  newList,
}: {
  film: Film
  row: string
  marks: CardMarks
  busy?: boolean
  say: (send: () => Promise<string>) => void
  tell: (asked: Promise<Told>) => void
  /** The remote starts on Já vi. */
  first: boolean
  /** Opens the form of a new Lista with it. */
  newList?: () => void
}) {
  const seen = film.seen ?? null
  // An import or a Sessão gave it: it does not leave from here.
  const stays = seen !== null && !!film.seenElsewhere
  const listed = marks.listed(film, row)
  const service = importedFrom(film.watchlist)
  return (
    <>
      <Button
        focusable
        hasTVPreferredFocus={first}
        selected={seen !== null}
        disabled={stays}
        accessibilityState={{ selected: seen !== null, disabled: stays }}
        onPress={() => tell(marks.see(film, seen === null ? 'seen' : null))}
      >
        <Text>{(seen === null ? '' : '✓ ') + CARD_MENU.seen}</Text>
      </Button>
      {stays && (
        <Text className="text-body-m text-fg-2">{film.seenElsewhere}</Text>
      )}
      <StarScale
        centred
        title={CARD_MENU.stars}
        rating={typeof seen === 'number' ? seen : null}
        choose={(rating) => tell(marks.see(film, rating))}
      />
      {service && listed ? (
        <Text className="text-body-m text-fg-2">
          {CARD_MENU.onImported(service)}. {CARD_MENU.removeAt(service)}
        </Text>
      ) : (
        <Button
          focusable
          selected={listed}
          accessibilityState={{ selected: listed, busy }}
          onPress={() => say(() => marks.list(film, !listed))}
        >
          <Text>{(listed ? '✓ ' : '') + CARD_MENU.list}</Text>
        </Button>
      )}
      {newList && (
        <Button focusable onPress={newList}>
          <Text>{NEW_LIST.fromCard}</Text>
        </Button>
      )}
    </>
  )
}
