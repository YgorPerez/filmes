import { useState } from 'react'
import { Text, View } from 'react-native'
import { ToWatchArea } from './to-watch-area'
import { useCardMarks } from './card-marks'
import { menuOver } from './story-menu'
import {
  find,
  holdOk,
  inSheet,
  onTv,
  press as pressOn,
  type Play,
} from './story-press'
import { PersonalArea } from './personal-screens'
import { ACCOUNT } from './story-you'
import { REMOVE_CONTINUE } from './remove-continue'
import { hardwareBack } from './story-react-native'
import { framed, framedNarrowLargeText, phone, tv } from './story-rooms'
import { ScreenFrame } from './story-screen'
import { FILMS } from './story-films'
import { ANA, FILM_PAGE, SHOW, titleClient } from './story-titles'
import type { ShowState } from './show-state'
import type { ToWatchCard, ToWatchFields, ToWatchView } from './to-watch'
import { toWatchList } from './to-watch-list'
import { TO_WATCH } from './to-watch-words'
import { pageWidth } from './viewport'
import { useViewport } from './viewport-root'

// Para ver (#3684): what she stopped and her list, in Explorar's cards. The TV's page is an item of its menu, and the
// phone's opens from Você. A card leaves when its sheet closes, and the remote goes to the one that took its place.

export default {
  title: 'Screens/ParaVer',
  decorators: [framed],
  parameters: { layout: 'fullscreen' },
}

const press = () => undefined
const CASA = 'casa'

const [farol, milagres, cais, vila] = FILMS as [
  ToWatchCard,
  ToWatchCard,
  ToWatchCard,
  ToWatchCard,
]
const TITLES: readonly ToWatchCard[] = [
  { ...milagres, started: true, household: CASA },
  { ...farol, watchlist: 'filmes' },
  { ...vila, watchlist: 'Trakt' },
  { ...cais, seen: undefined, watchlist: 'filmes' },
]
/** Enough for the page to scroll. */
const MANY = Array.from({ length: 40 }, (_, i) => ({
  ...TITLES[(i % 3) + 1]!,
  id: 'tt91000' + String(i).padStart(2, '0'),
}))

const NEVER = new Promise<never>(press)

/** What each filter has: a série she put aside is in its own alone. */
const SITUATION: Record<
  NonNullable<ToWatchFields['situacao']> | 'todos',
  (film: ToWatchCard) => boolean
> = {
  todos: ({ state }) => !state,
  comecados: ({ state, started }) => !state && !!started,
  'minha-lista': ({ state, started }) => !state && !started,
  pausadas: ({ state }) => state === 'paused',
  larguei: ({ state }) => state === 'left',
}

/** The site, which takes a title out of the page with her list. */
function siteOf(titles: readonly ToWatchCard[]) {
  const out = new Set<string>()
  const states = new Map<string, ShowState | null>()
  return {
    async read(this: void, fields: ToWatchFields): Promise<ToWatchView> {
      const stated = titles.map((film) => ({
        ...film,
        state: states.has(film.id)
          ? (states.get(film.id) ?? undefined)
          : film.state,
      }))
      const situation = SITUATION[fields.situacao ?? 'todos']
      const films = stated.filter(
        (film) => !out.has(film.id) && situation(film),
      )
      const aside = stated.filter(({ state }) => state).length
      return {
        films,
        total: films.length,
        next: null,
        ...(aside && { aside }),
      }
    },
    client: {
      ...titleClient(FILM_PAGE),
      async showState(_person: string, film: string, state: ShowState | null) {
        states.set(film, state)
        const you = FILM_PAGE.you && { ...FILM_PAGE.you, showState: state }
        return { notice: '', page: { ...FILM_PAGE, you } }
      },
      async titleAction(
        _person: string,
        film: string,
        { kind }: { kind: string },
      ) {
        if (kind === 'want') out.delete(film)
        else out.add(film)
        const page = {
          ...FILM_PAGE,
          you: FILM_PAGE.you && {
            ...FILM_PAGE.you,
            actions: [{ kind: out.has(film) ? 'want' : 'unwant' } as const],
          },
        }
        return { notice: 'Salvo.', page }
      },
    },
  }
}

function ParaVer({
  television = false,
  titles = TITLES,
  fields,
  read,
}: {
  television?: boolean
  titles?: readonly ToWatchCard[]
  /** What she chose before. */
  fields?: ToWatchFields
  /** In place of the site's answer. */
  read?: () => Promise<ToWatchView>
}) {
  const { width } = useViewport()
  const [site] = useState(() => siteOf(titles))
  const [list] = useState(() => {
    const kept = toWatchList()
    if (fields) void kept.open('ana', site.read).then(() => kept.choose(fields))
    return kept
  })
  const marks = useCardMarks(site.client, ANA)
  // A title's page over hers, which the way back draws anew.
  const [title, open] = useState<string>()
  return (
    <ScreenFrame
      television={television}
      tab={television ? 'toWatch' : 'you'}
      beside
    >
      {title ? (
        <Text
          accessibilityRole="button"
          className="text-title-m text-fg"
          onPress={() => open(undefined)}
        >
          Voltar
        </Text>
      ) : (
        <ToWatchArea
          list={list}
          owner="ana"
          read={read ?? site.read}
          marks={marks}
          television={television}
          width={pageWidth(width, television)}
          posterSize="medium"
          actions={{
            press: (film) => open(film.title),
            sheet: {
              open: (film) => open(film.title),
              play: press,
              resumes: (film) => !!film.started && film.household === CASA,
              remove: ({ id }) => {
                list.removed(id)
              },
            },
          }}
          explore={press}
          back={television ? undefined : press}
        />
      )}
    </ScreenFrame>
  )
}

type Room = { canvasElement: HTMLElement }

async function until(what: string, found: () => boolean) {
  for (const start = performance.now(); !found();) {
    if (performance.now() - start > 10_000) throw new Error('No ' + what)
    await new Promise(requestAnimationFrame)
  }
}

/** The card of `title`, whose name a screen reader hears first. */
const cardOf = (room: HTMLElement, title: string) =>
  [...room.querySelectorAll<HTMLElement>('[role="button"], button')].find(
    (card) => card.ariaLabel?.startsWith(title),
  )
const says = (room: HTMLElement, words: string) =>
  until(words, () => !!room.textContent?.includes(words))
const standsOn = (title: string) =>
  until(
    'focus on ' + title,
    () => !!document.activeElement?.ariaLabel?.startsWith(title),
  )

const drawn = async ({ canvasElement: room }: Room) => {
  await says(room, TO_WATCH.count(4))
  for (const { title } of TITLES)
    if (!cardOf(room, title!)) throw new Error('No card of ' + title)
}

export const Phone = { ...phone, render: () => <ParaVer />, play: drawn }
export const TV = { ...tv, render: () => <ParaVer television />, play: drawn }

export const TVMenuOver = {
  ...tv,
  render: () => <ParaVer television />,
  play: async (room: Room) => {
    await drawn(room)
    await menuOver('Para ver')(room)
  },
}

const nothing = () => Promise.resolve({ films: [], total: 0, next: null })

export const PhoneEmpty = {
  ...phone,
  render: () => <ParaVer read={nothing} />,
  play: ({ canvasElement }: Room) =>
    says(canvasElement, TO_WATCH.empty.explore),
}
export const TVEmpty = {
  ...tv,
  render: () => <ParaVer television read={nothing} />,
  play: ({ canvasElement }: Room) =>
    says(canvasElement, TO_WATCH.empty.explore),
}

/** Nothing under the filters: the way out of them brings the titles back. */
export const PhoneFilteredEmpty = {
  ...phone,
  render: () => (
    <ParaVer titles={TITLES.slice(1)} fields={{ situacao: 'comecados' }} />
  ),
  play: async ({ canvasElement: room, userEvent }: Room & Play) => {
    await says(room, TO_WATCH.filtered.title)
    await pressOn(userEvent)(TO_WATCH.filtered.clear)
    await says(room, TO_WATCH.count(3))
  },
}

export const PhoneOnItsWay = {
  ...phone,
  render: () => <ParaVer read={() => NEVER} />,
}
export const TVOnItsWay = {
  ...tv,
  render: () => <ParaVer television read={() => NEVER} />,
}

/** It opens on the first card, and comes back on the one she left. */
export const TVFocus = {
  ...tv,
  render: () => <ParaVer television titles={MANY} />,
  play: ({ canvasElement: room, userEvent }: Room & Play) =>
    onTv(async () => {
      await says(room, TO_WATCH.count(40))
      const cards = () => [...room.querySelectorAll<HTMLElement>('[data-hint]')]
      const back = async () => {
        await userEvent.click(await find('[role=button]', 'Voltar'))
        await until('cards', () => cards().length > 3)
      }
      // The page as the TV draws it, which it was not before `onTv`.
      cards()[0]!.click()
      await back()
      await until(
        'focus on the first card',
        () => document.activeElement === cards()[0],
      )
      cards()[3]!.focus()
      cards()[3]!.click()
      await back()
      await until(
        'focus on the card she left',
        () => document.activeElement === cards()[3],
      )
    }),
}

/** Out of her list, the card leaves as its sheet closes, and the remote goes
 * to the one that took its place. */
export const TVLeaves = {
  ...tv,
  render: () => <ParaVer television />,
  play: ({ canvasElement: room, userEvent }: Room & Play) =>
    onTv(async () => {
      await drawn({ canvasElement: room })
      const card = cardOf(room, farol.title!)!
      card.focus()
      await holdOk(card)
      await pressOn(userEvent)('✓ Minha lista')
      await until('title off her list', () => !!inSheet('Minha lista'))
      if (!cardOf(room, farol.title!)) throw new Error('It left too soon')
      hardwareBack()
      await until('card gone', () => !cardOf(room, farol.title!))
      await says(room, TO_WATCH.count(3))
      await standsOn(vila.title!)
    }),
}

/** The same button again, with the sheet open, and the card stays. */
export const PhoneUndone = {
  ...phone,
  render: () => <ParaVer />,
  play: async ({ canvasElement: room, userEvent }: Room & Play) => {
    await drawn({ canvasElement: room })
    const click = pressOn(userEvent)
    await click('Opções: ' + farol.title)
    await click('✓ Minha lista')
    // The page behind has a filter of the same name.
    await until('title off her list', () => !!inSheet('Minha lista'))
    await userEvent.click(inSheet('Minha lista')!)
    await until('title on her list', () => !!inSheet('✓ Minha lista'))
    await click('Fechar')
    await until('closed sheet', () => !document.querySelector('[role=dialog]'))
    await drawn({ canvasElement: room })
  },
}

/** Out of Continuar assistindo, a title that is on no list stays. */
export const TVHidden = {
  ...tv,
  render: () => <ParaVer television />,
  play: ({ canvasElement: room, userEvent }: Room & Play) =>
    onTv(async () => {
      await drawn({ canvasElement: room })
      const card = cardOf(room, milagres.title!)!
      card.focus()
      await holdOk(card)
      await pressOn(userEvent)(REMOVE_CONTINUE.remove)
      await until('asked', () => !!inSheet('✓ ' + REMOVE_CONTINUE.remove))
      hardwareBack()
      await standsOn(milagres.title!)
      await says(room, TO_WATCH.count(4))
    }),
}

export const PhoneRemoved = {
  ...phone,
  render: () => <ParaVer />,
  play: async ({ canvasElement: room, userEvent }: Room & Play) => {
    await drawn({ canvasElement: room })
    const click = pressOn(userEvent)
    await click('Opções: ' + milagres.title)
    await click(REMOVE_CONTINUE.remove)
    await until('asked', () => !!inSheet('✓ ' + REMOVE_CONTINUE.remove))
    if (!cardOf(room, milagres.title!)) throw new Error('It left too soon')
    await click('Fechar')
    await until('closed sheet', () => !document.querySelector('[role=dialog]'))
    await drawn({ canvasElement: room })
  },
}

/** Pressed again with the sheet open, Remover takes nothing out. */
export const PhoneRemovalUndone = {
  ...phone,
  render: () => <ParaVer />,
  play: async ({ canvasElement: room, userEvent }: Room & Play) => {
    await drawn({ canvasElement: room })
    const click = pressOn(userEvent)
    await click('Opções: ' + milagres.title)
    await click(REMOVE_CONTINUE.remove)
    await click('✓ ' + REMOVE_CONTINUE.remove)
    await until('taken back', () => !!inSheet(REMOVE_CONTINUE.remove))
    await click('Fechar')
    await until('closed sheet', () => !document.querySelector('[role=dialog]'))
    await drawn({ canvasElement: room })
  },
}

/** A next page that did not come says so, with the way to ask again. */
export const PhoneNextFailed = {
  ...phone,
  render: () => {
    let page = 0
    return (
      <View className="flex-1">
        <ParaVer
          read={() =>
            page++
              ? Promise.reject(new Error('offline'))
              : Promise.resolve({ films: [...TITLES], total: 40, next: '4' })
          }
        />
      </View>
    )
  },
  play: ({ canvasElement }: Room) => says(canvasElement, TO_WATCH.pages.failed),
}

/** Her Conta alone, on a phone in no Casa: Sua Conta is its Você. */
function NoCasa({ opens }: { opens?: (title: string) => void }) {
  const [account] = useState(() => ({
    ...ACCOUNT,
    // `ACCOUNT` is on a phone of a Casa, which asks for the profile in use.
    access: async () => ({ person: 'ana', signedIn: true, alone: true }),
    toWatch: siteOf(TITLES).read,
  }))
  return (
    <ScreenFrame television={false} brand={false}>
      <PersonalArea
        friendsOnly={false}
        account={account}
        openUrl={press}
        back={press}
        accountChanged={press}
        connect={press}
        toWatch={{
          posterSize: 'medium',
          title: ({ title }) => opens?.(title!),
          explore: press,
        }}
      />
    </ScreenFrame>
  )
}

/** The row, and not her Perfil under it, which may have the same titles. */
const rowOf = (room: HTMLElement) =>
  until(
    'row',
    () => !!cardOf(room, TO_WATCH.allLabel) && !!cardOf(room, milagres.title!),
  )

/** The row is over her shortcuts. */
export const PhoneNoCasa = {
  ...phone,
  render: () => <NoCasa />,
  play: async ({ canvasElement: room }: Room) => {
    await rowOf(room)
    const words = room.textContent
    const row = words.indexOf(TO_WATCH.title)
    if (row < 0 || row > words.indexOf('Seus atalhos'))
      throw new Error('Para ver is under her shortcuts')
  },
}

function NoCasaPressed() {
  const [did, say] = useState('')
  return (
    <>
      <NoCasa opens={(title) => say('Abre ' + title)} />
      <Text testID="did" className="absolute opacity-0">
        {did}
      </Text>
    </>
  )
}

/** Over Sua Conta, a card opens the site and its sheet can hide it. */
export const PhoneNoCasaPage = {
  ...phone,
  render: () => <NoCasaPressed />,
  play: async ({ canvasElement: room, userEvent }: Room & Play) => {
    await rowOf(room)
    await pressOn(userEvent)(TO_WATCH.allLabel)
    await drawn({ canvasElement: room })
    const click = pressOn(userEvent)
    await click('Opções: ' + milagres.title)
    await until('hide action', () => !!inSheet(REMOVE_CONTINUE.remove))
    await click('Fechar')
    await until('closed sheet', () => !document.querySelector('[role=dialog]'))
    await userEvent.click(cardOf(room, milagres.title!)!)
    await says(room, 'Abre ' + milagres.title)
  },
}

const PAUSED: readonly ToWatchCard[] = [
  ...TITLES,
  {
    id: SHOW.id,
    kind: 'show',
    title: SHOW.title,
    poster: SHOW.poster ?? undefined,
    state: 'paused',
  },
]

/** The five filters of what to show, each whole on the screen. */
function fiveChoices(room: HTMLElement) {
  const words = Object.values(TO_WATCH.situations)
  const chips = words.map((name) => cardOf(room, name)!)
  if (chips.length !== 5) throw new Error('There are ' + chips.length)
  for (const chip of chips) {
    const { left, right } = chip.getBoundingClientRect()
    if (left < 0 || right > innerWidth)
      throw new Error(chip.textContent + ' is cut at ' + right)
  }
}

/** Pausadas has the série she paused (#4230), which no other filter has;
 * taken off, it leaves as the sheet closes. */
const resumes = async (
  { canvasElement: room, userEvent }: Room & Play,
  close: () => void | Promise<void>,
) => {
  await says(room, TO_WATCH.count(4))
  fiveChoices(room)
  const click = pressOn(userEvent)
  await click(TO_WATCH.situations.pausadas)
  await until('the série', () => !!cardOf(room, SHOW.title))
  const card = cardOf(room, SHOW.title)!
  card.focus()
  await holdOk(card)
  await click('✓ Pausado')
  await until('neither', () => !!inSheet('Pausado'))
  if (!cardOf(room, SHOW.title)) throw new Error('It left too soon')
  await close()
  await until('card gone', () => !cardOf(room, SHOW.title))
  await says(room, TO_WATCH.filtered.title)
}

export const PhonePaused = {
  ...phone,
  render: () => <ParaVer titles={PAUSED} fields={{ situacao: 'pausadas' }} />,
  play: async ({ canvasElement: room }: Room) => {
    await until('the série', () => !!cardOf(room, SHOW.title))
    fiveChoices(room)
  },
}

export const TVPaused = {
  ...tv,
  render: () => (
    <ParaVer television titles={PAUSED} fields={{ situacao: 'pausadas' }} />
  ),
  play: PhonePaused.play,
}

/** The narrowest phone, with the largest font: the filters go on in more
 * lines, and none is cut. */
export const PhonePausedNarrow = {
  ...PhonePaused,
  decorators: [framedNarrowLargeText],
}

export const PhoneResumed = {
  ...phone,
  render: () => <ParaVer titles={PAUSED} />,
  play: (page: Room & Play) =>
    resumes(page, () => pressOn(page.userEvent)('Fechar')),
}

/** With no card left, the remote goes to the way out of the filters. */
export const TVResumed = {
  ...tv,
  render: () => <ParaVer television titles={PAUSED} />,
  play: (page: Room & Play) =>
    onTv(async () => {
      await resumes(page, () => void hardwareBack())
      await until(
        'focus on the way out',
        () => document.activeElement?.textContent === TO_WATCH.filtered.clear,
      )
    }),
}

/** Every title she has is a série she put aside. */
export const PhoneOnlyAside = {
  ...phone,
  render: () => <ParaVer titles={PAUSED.slice(-1)} />,
  play: ({ canvasElement }: Room) => says(canvasElement, TO_WATCH.onlyAside),
}
