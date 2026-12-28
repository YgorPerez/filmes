// What she does with a title on its page's first screen (#2948), on the phone
// and the TV: Minha lista, Já vi and her stars under Assistir, as the site's
// (`frontend/src/ui/film-actions.tsx`), and the rare actions in the ⋯, or
// written out when they are too few for a menu (map #2937, D37).
import { type ReactNode, useEffect, useState } from 'react'
import { Pressable, ScrollView, View } from 'react-native'
import { announceTrouble, NOT_SAVED, TRY_AGAIN, type Told } from './announce'
import { More } from './card-menu'
import { CARD_MENU } from './card-menu-words'
import type { CardMarks } from './card-marks'
import type { finderClient } from './client'
import { editResult } from './edit-feedback'
import type { FilmInput } from './edits'
import { MarkGlyph, type MarkIcon } from './mark-glyph'
import type { ViewNode } from './native-refs'
import { optimisticWrites } from './optimistic'
import type { PersonalClient } from './personal'
import type { Spot } from './question'
import type { ShowState } from './show-state'
import { sayAside, ShowStates } from './show-states'
import { DERIVED_RATING } from './show-parts'
import { Stars, StarScale } from './star-scale'
import {
  APP_TITLE_PAGE,
  TITLE_PAGE,
  actionKeys,
  actionLabel,
  inMenu,
  UNDO_MS,
  type TitleAction,
  type TitleActionDone,
  type TitlePage,
  type TitleYou,
} from './title-page'
import { landFocus } from './tv-focus'
import { Button } from './ui/button'
import { Dialog, DialogContent } from './ui/dialog'
import { Text } from './ui/text'
import { PageFrameContext } from './use-landing'
import { useHere } from './use-here'
import { useViewport } from './viewport-root'
import { RING } from './focus-ring'

const quiet = 'text-body-m text-fg-2'

export type ActionClient = Pick<
  ReturnType<typeof finderClient>,
  'rateTitle' | 'seenTitle' | 'unseeTitle' | 'titleAction'
>

type Shown = { page: TitlePage; notice?: string }

/** What a mark of hers changes on the page before the site answers (#3789). */
type Marked = Pick<TitleYou, 'watched' | 'rating' | 'derived'>

const marksOf = ({ you }: TitlePage): Marked => ({
  watched: you?.watched,
  rating: you?.rating,
  derived: you?.derived,
})

const marked = (page: TitlePage, marks: Marked): TitlePage => ({
  ...page,
  you: page.you && { ...page.you, ...marks },
})

const NOT_WATCHED: Marked = {
  watched: false,
  rating: undefined,
  derived: undefined,
}

/** Não vi's Desfazer: how long it lasts, and what it brings back. */
type Held = { ms: number; before: Marked }

type Asked = {
  client: ActionClient
  account: PersonalClient
  /** The page's profile is this phone's own Conta. */
  personal: boolean
  page?: TitlePage
  person: string
  film: string
  title: string
  /** Where the app keeps her Pausado and Larguei; none for a profile that
   * cannot mark. */
  marks?: CardMarks
  /** Já vi today, as this Casa logs it. */
  watched?: () => Promise<unknown>
  /** Shows a page, and what the site said of it. */
  show: (done: Shown) => void
  /** Reads the page again. */
  again: () => void
}

/** Her marks on the title. Já vi and her Nota show at once and go back if they
 * are not saved (#3789); the rest waits for the answer. An edit of her own
 * Conta goes one at a time: each needs the version the last one left. */
export function useTitleActions({
  client,
  account,
  personal,
  page,
  person,
  film,
  title,
  marks: kept,
  watched,
  show,
  again,
}: Asked) {
  const here = useHere()
  const [busy, setBusy] = useState(false)
  const [held, hold] = useState<Held>()
  const [retry, setRetry] = useState<() => Promise<Told>>()
  const [write] = useState(() =>
    optimisticWrites<Shown & { held?: Held }>((_film, { held, ...shown }) => {
      show(shown)
      hold(held)
    }),
  )
  const you = page?.you
  const mine = personal && !!you?.version
  function once(send: () => Promise<unknown>) {
    if (busy || !page) return
    setBusy(true)
    void send().finally(() => setBusy(false))
  }
  /** Offers to ask again what was not saved: here, or at the foot of the
   * screen once she left the page. */
  const settle = async (asked: Promise<Told>) => {
    setRetry(undefined)
    const told = await asked
    if (!here.current) announceTrouble(title, told)
    else if (told.retry) setRetry(() => told.retry)
  }
  /** Asks the site. With `marks`, the page has them before it answers. */
  const put = async (
    from: TitlePage,
    send: () => Promise<TitleActionDone>,
    marks?: Marked,
    undoMs?: number,
  ): Promise<Told> => {
    const before = marksOf(from)
    const next = marks && {
      page: marked(from, marks),
      held: undoMs ? { ms: undoMs, before } : undefined,
    }
    const { saved, passed, sure } = await write(
      film,
      { page: from },
      next,
      async () => {
        const { page, notice, undoMs: ms } = await send()
        return { page, notice, held: ms ? { ms, before } : undefined }
      },
    )
    if (saved || (passed && marks)) return { notice: '' }
    if (!passed) show({ page: sure.page, notice: NOT_SAVED })
    return {
      notice: NOT_SAVED,
      retry: () => put(sure.page, send, marks, undoMs),
    }
  }
  /** What this phone or the Casa logs: the page says it at once, and is read
   * again once it is kept. `keep` answers with what to say when it waits for a
   * connection, or `refused` once it said why it was not kept. */
  const log = async (
    from: TitlePage,
    marks: Marked | undefined,
    keep: () => Promise<{ waits?: string; refused?: boolean } | void>,
    undoMs?: number,
  ): Promise<Told> => {
    hold(undefined)
    const next = marks ? marked(from, marks) : from
    show({ page: next })
    return keep().then(
      (kept): Told => {
        if (kept?.refused) show({ page: from })
        else if (kept?.waits !== undefined)
          show({ page: next, notice: kept.waits })
        else {
          if (undoMs) hold({ ms: undoMs, before: marksOf(from) })
          again()
        }
        return { notice: '' }
      },
      (): Told => {
        show({ page: from, notice: NOT_SAVED })
        return {
          notice: NOT_SAVED,
          retry: () => log(from, marks, keep, undoMs),
        }
      },
    )
  }
  /** Her own edit, which this phone keeps while there is no connection. */
  const save = (from: TitlePage, input: FilmInput, marks?: Marked) =>
    log(
      from,
      marks,
      async () => {
        const result = await account.edits(person).save({
          film,
          input: { ...input, title },
          version: from.you!.version!,
        })
        if (editResult(result)) return
        // Kept on this phone until there is a connection.
        return !result.to && !result.locked ? { waits: '' } : { refused: true }
      },
      input.action === 'nao-vi' ? UNDO_MS : undefined,
    )
  function see() {
    if (!page) return
    const seen = !!you?.watched
    const marks = seen ? NOT_WATCHED : { ...marksOf(page), watched: true }
    if (mine && page.kind !== 'show')
      return once(() =>
        settle(save(page, { action: seen ? 'nao-vi' : 'registrar' }, marks)),
      )
    if (seen)
      return void settle(
        put(page, () => client.unseeTitle(person, film), marks, UNDO_MS),
      )
    // No one saw a whole series today.
    if (!watched)
      return void settle(put(page, () => client.seenTitle(person, film), marks))
    once(() =>
      settle(
        log(page, marks, async () => {
          if ((await watched()) === 'pending')
            return { waits: APP_TITLE_PAGE.pending }
        }),
      ),
    )
  }
  function rate(rating: number) {
    if (!page) return
    const marks: Marked = { watched: true, rating, derived: undefined }
    if (mine)
      return once(() =>
        settle(save(page, { action: 'nota', rating: String(rating) }, marks)),
      )
    void settle(put(page, () => client.rateTitle(person, film, rating), marks))
  }
  // On a série alone.
  const serie = kept &&
    you?.showState !== undefined && {
      id: film,
      title,
      state: you.showState,
    }
  const aside = serie && {
    now: kept.aside(serie),
    /** `back`: where the TV's remote goes once Desfazer is gone. */
    put: (state: ShowState | null, back?: Spot | null) =>
      sayAside({
        marks: kept,
        film: serie,
        state,
        before: kept.aside(serie),
        back,
        // Its line of the day comes with the page.
        saved: again,
      }),
  }
  return {
    busy,
    aside,
    undoMs: held?.ms,
    see,
    undo: () => {
      if (!page || !held) return
      void settle(
        put(page, () => client.unseeTitle(person, film, true), held.before),
      )
    },
    rate,
    /** Asks again what was not saved. */
    retry: retry && (() => void settle(retry())),
    run: (action: TitleAction) =>
      once(async () => {
        if (!page) return
        const list = action.kind === 'want' || action.kind === 'unwant'
        await settle(
          mine && list
            ? save(page, {
                action: action.kind === 'want' ? 'quero-ver' : 'tirar-da-lista',
              })
            : put(page, () => client.titleAction(person, film, action)),
        )
      }),
  }
}

type TitleActions = ReturnType<typeof useTitleActions>

/** A mark of hers, on or off, by its name alone: the check, in the place of
 * its icon, says it is on. */
function Mark({
  icon,
  on,
  busy,
  disabled,
  press,
  beside,
  children,
}: {
  /** One over the other, beside her stars. */
  beside: boolean
  icon: MarkIcon
  on: boolean
  busy: boolean
  disabled?: boolean
  press: () => void
  children: string
}) {
  const { fontScale } = useViewport()
  return (
    <Button
      focusable
      selected={on}
      disabled={disabled}
      accessibilityState={{ selected: on, busy, disabled }}
      onPress={press}
      className={beside || fontScale >= 1.4 ? 'w-full' : SHARE}
    >
      <View className="flex-row items-center justify-center gap-2">
        <MarkGlyph icon={on ? 'check' : icon} />
        <Text>{children}</Text>
      </View>
    </Button>
  )
}

/** A button's share of a row on the page. */
const SHARE = 'min-w-36 flex-1'

const isWant = ({ kind }: TitleAction) => kind === 'want' || kind === 'unwant'

/** Minha lista and Já vi, side by side, then her stars. A Casa of two or more
 * logs the watch and each one's Nota together (`registration`). */
export function TitleMarks({
  you,
  show,
  actions,
  name,
  group,
  registration,
  notice,
  television,
}: {
  television: boolean
  you: TitleYou
  /** A series: its episodes are what a Casa logs. */
  show: boolean
  actions: TitleActions
  /** Who chooses. */
  name: string
  group: boolean
  registration?: ReactNode
  /** What the site said of the last one. */
  notice?: string
}) {
  const { busy, undoMs, retry } = actions
  const list = you.actions.find(isWant)
  const together = group && !show
  const seen = !!you.watched
  const { fontScale } = useViewport()
  // On the TV the two marks, one over the other, stand beside her stars, which
  // are as tall: the tabs fit on the first screen (#3553).
  const beside = television && !together && fontScale < 1.4
  const stars = !together && (
    <StarScale
      title={
        you.derived ? DERIVED_RATING : group ? 'Nota de ' + name : 'Sua nota'
      }
      rating={you.rating}
      choose={actions.rate}
    />
  )
  return (
    <View className="gap-3">
      <View className={beside ? 'flex-row items-center gap-5' : 'gap-3'}>
        <View className={beside ? 'flex-1 gap-2' : 'flex-row flex-wrap gap-2'}>
          <Mark
            beside={beside}
            icon="plus"
            on={list?.kind !== 'want'}
            busy={busy}
            // An import put it there: it does not leave from here.
            disabled={!list}
            press={() => list && actions.run(list)}
          >
            {CARD_MENU.list}
          </Mark>
          {together ? (
            registration
          ) : (
            <Mark
              beside={beside}
              icon="eye"
              on={seen}
              busy={busy}
              disabled={seen && !!you.seenElsewhere}
              press={actions.see}
            >
              {CARD_MENU.seen}
            </Mark>
          )}
        </View>
        {beside && <View className="w-82">{stars}</View>}
      </View>
      {(!!notice || !!undoMs || !!retry) && (
        <View className="flex-row flex-wrap items-center gap-3">
          {!!notice && (
            <Text accessibilityLiveRegion="polite" className={quiet}>
              {notice}
            </Text>
          )}
          {!!undoMs && <Undo ms={undoMs} press={actions.undo} />}
          {retry && (
            <Button focusable onPress={retry}>
              <Text>{TRY_AGAIN}</Text>
            </Button>
          )}
        </View>
      )}
      {!beside && stars}
      {together && you.rating != null && (
        <Stars rating={you.rating} lead={'Nota de ' + name + ' ·'} />
      )}
      {seen && !!you.seenElsewhere && (
        <Text className={quiet}>{you.seenElsewhere}</Text>
      )}
    </View>
  )
}

/** Desfazer, while the site still holds what a Não vi took. */
function Undo({ ms, press }: { ms: number; press: () => void }) {
  const [open, setOpen] = useState(true)
  useEffect(() => {
    const timer = setTimeout(() => setOpen(false), ms)
    return () => clearTimeout(timer)
  }, [ms])
  if (!open) return null
  return (
    <Button focusable onPress={press}>
      <Text>{CARD_MENU.undo}</Text>
    </Button>
  )
}

/** The host's rare actions (Baixar, Usar arquivo ou link próprio, Remover de
 * Continuar assistindo), as full-width choices of the `menu`, or as buttons of
 * the page. `close` closes the menu. Each has its key. */
export type RareActions = (menu: boolean, close: () => void) => ReactNode[]

/** Nunca mais, or a Tirar o Veto for each of hers. */
function Vetoes({
  you,
  actions,
  menu,
  close,
}: {
  you?: TitleYou
  actions: TitleActions
  menu: boolean
  close: () => void
}) {
  const vetoes = you?.actions.filter((action) => !isWant(action)) ?? []
  return vetoes.map((action, index) => (
    <Button
      key={actionKeys(vetoes)[index]}
      focusable
      className={menu ? undefined : SHARE}
      onPress={() => {
        close()
        actions.run(action)
      }}
    >
      <Text className="text-center">{actionLabel(action)}</Text>
    </Button>
  ))
}

/** Whether the rare actions are enough for a ⋯; while the page is `reading`,
 * any at all are. `aside`: Pausado and Larguei are among them. */
export function rareInMenu(
  rare: RareActions,
  you?: TitleYou,
  reading = false,
  aside = false,
) {
  const hosts = rare(true, () => undefined).filter(Boolean).length
  if (reading) return hosts > 0
  const vetoes = you?.actions.filter((action) => !isWant(action)).length ?? 0
  return inMenu(hosts + vetoes + (aside ? 2 : 0))
}

type RareProps = { rare: RareActions; you?: TitleYou; actions: TitleActions }

const stay = () => undefined

/** The rare actions on the page, as her marks are over them. */
export function RareRow({ rare, you, actions }: RareProps) {
  return (
    <View className="flex-row flex-wrap gap-2">
      {rare(false, stay)
        .filter(Boolean)
        .map((action, index) => (
          <View key={index} className={SHARE}>
            {action}
          </View>
        ))}
      {actions.aside && (
        <ShowStates now={actions.aside.now} choose={actions.aside.put} />
      )}
      <Vetoes you={you} actions={actions} menu={false} close={stay} />
    </View>
  )
}

/** The ⋯'s own piece, which has the focus back. */
function remember() {
  let last: ViewNode | null = null
  return {
    keep: (node: ViewNode | null) => {
      last = node
    },
    node: () => last,
  }
}

/** The ⋯: the rare actions in a sheet, as a card's. */
export function RareMenu({
  title,
  television,
  rare,
  you,
  actions,
}: RareProps & { title: string; television: boolean }) {
  const [open, setOpen] = useState(false)
  const [opener] = useState(remember)
  function close() {
    setOpen(false)
    landFocus(television, opener.node())
  }
  return (
    <>
      <Pressable
        ref={(node: ViewNode | null) => opener.keep(node)}
        focusable
        accessibilityRole="button"
        accessibilityLabel={TITLE_PAGE.more}
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen(true)}
        className={`min-h-12 min-w-12 items-center justify-center rounded-md ${RING}`}
      >
        <More bare />
      </Pressable>
      <Dialog open={open} onOpenChange={(next) => next || close()}>
        <DialogContent side={television ? 'center' : 'bottom'}>
          {/* The sheet has a scroll of its own, not the page's. */}
          <PageFrameContext value={null}>
            <ScrollView
              className="grow-0"
              keyboardShouldPersistTaps="handled"
              contentContainerClassName="gap-3 p-4"
            >
              <Text
                accessibilityRole="header"
                numberOfLines={2}
                className="text-title-m text-fg"
              >
                {title}
              </Text>
              {rare(true, close)}
              {actions.aside && (
                <ShowStates
                  now={actions.aside.now}
                  preferred={television}
                  choose={(state) => {
                    close()
                    if (actions.aside) actions.aside.put(state, opener.node())
                  }}
                />
              )}
              <Vetoes you={you} actions={actions} menu close={close} />
              {/* The TV has Back. */}
              {!television && (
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
          </PageFrameContext>
        </DialogContent>
      </Dialog>
    </>
  )
}
