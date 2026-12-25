// What she does with a title on its page's first screen (#2948), on the phone
// and the TV: Minha lista, Já vi and her stars under Assistir, as the site's
// (`frontend/src/ui/film-actions.tsx`), and the rare actions in the ⋯, or
// written out when they are too few for a menu (map #2937, D37).
import { type ReactNode, useEffect, useState } from 'react'
import { Pressable, ScrollView, View } from 'react-native'
import { More } from './card-menu'
import { CARD_MENU } from './card-menu-words'
import type { finderClient } from './client'
import { editResult, storageFailed } from './edit-feedback'
import type { FilmInput } from './edits'
import { MarkGlyph, type MarkIcon } from './mark-glyph'
import type { ViewNode } from './native-refs'
import type { PersonalClient } from './personal'
import { Stars, StarScale } from './star-scale'
import {
  actionKeys,
  actionLabel,
  inMenu,
  TITLE_PAGE,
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
import { useViewport } from './viewport-root'
import { RING } from './focus-ring'

const quiet = 'text-body-m text-fg-2'

/** How long Não vi's Desfazer lasts, as the server holds it. */
const UNDO_MS = 10_000

export type ActionClient = Pick<
  ReturnType<typeof finderClient>,
  'rateTitle' | 'seenTitle' | 'unseeTitle' | 'titleAction'
>

type Asked = {
  client: ActionClient
  account: PersonalClient
  /** The page's profile is this phone's own Conta. */
  personal: boolean
  page?: TitlePage
  person: string
  film: string
  title: string
  /** Já vi today, as this Casa logs it. */
  watched?: () => Promise<unknown>
  /** Shows the page the site answered with. */
  show: (done: { page: TitlePage; notice?: string }) => void
  /** Reads the page again. */
  again: () => void
}

/** Her marks on the title: one at a time, the page and what the site said in
 * the answer. */
export function useTitleActions({
  client,
  account,
  personal,
  page,
  person,
  film,
  title,
  watched,
  show,
  again,
}: Asked) {
  const [busy, setBusy] = useState(false)
  const [undoMs, hold] = useState<number>()
  const you = page?.you
  const mine = personal && !!you?.version
  function once(send: () => Promise<unknown>) {
    if (busy || !page) return
    setBusy(true)
    hold(undefined)
    void send().finally(() => setBusy(false))
  }
  /** Her own edit, which this phone keeps while there is no connection. */
  const save = (input: FilmInput) =>
    account
      .edits(person)
      .save({ film, input: { ...input, title }, version: you!.version! })
      .then((result) => {
        if (!editResult(result)) return
        if (input.action === 'nao-vi') hold(UNDO_MS)
        again()
      }, storageFailed)
  const ask = (answer: Promise<TitleActionDone>) =>
    answer.then(
      (done) => {
        show(done)
        hold(done.undoMs)
      },
      () => show({ page: page!, notice: TITLE_PAGE.failed }),
    )
  function see() {
    if (mine && page?.kind !== 'show')
      return save({ action: you.watched ? 'nao-vi' : 'registrar' })
    if (you?.watched) return ask(client.unseeTitle(person, film))
    // No one saw a whole series today.
    if (!watched) return ask(client.seenTitle(person, film))
    return watched().then(
      (kept) =>
        kept === 'pending'
          ? show({ page: page!, notice: TITLE_PAGE.pending })
          : again(),
      () => show({ page: page!, notice: TITLE_PAGE.failed }),
    )
  }
  return {
    busy,
    undoMs,
    see: () => once(see),
    undo: () => once(() => ask(client.unseeTitle(person, film, true))),
    rate: (rating: number) =>
      once(() =>
        mine
          ? save({ action: 'nota', rating: String(rating) })
          : ask(client.rateTitle(person, film, rating)),
      ),
    run: (action: TitleAction) =>
      once(() =>
        mine && (action.kind === 'want' || action.kind === 'unwant')
          ? save({
              action: action.kind === 'want' ? 'quero-ver' : 'tirar-da-lista',
            })
          : ask(client.titleAction(person, film, action)),
      ),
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
  const { busy, undoMs } = actions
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
        you.derived
          ? 'Nota calculada pelos episódios'
          : group
            ? 'Nota de ' + name
            : 'Sua nota'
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
      {(!!notice || !!undoMs) && (
        <View className="flex-row flex-wrap items-center gap-3">
          {!!notice && (
            <Text accessibilityLiveRegion="polite" className={quiet}>
              {notice}
            </Text>
          )}
          {!!undoMs && <Undo ms={undoMs} press={actions.undo} />}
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
 * any at all are. */
export function rareInMenu(rare: RareActions, you?: TitleYou, reading = false) {
  const hosts = rare(true, () => undefined).filter(Boolean).length
  if (reading) return hosts > 0
  const vetoes = you?.actions.filter((action) => !isWant(action)).length ?? 0
  return inMenu(hosts + vetoes)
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
