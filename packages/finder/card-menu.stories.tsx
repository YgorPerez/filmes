import { useState } from 'react'
import { Text, View } from 'react-native'
import { useCardMarks } from './card-marks'
import { CardMenu } from './card-menu'
import { TitleCard } from './cinema'
import { Choice } from './access'
import { cardsWithoutDots, evenCards } from './story-cards'
import { HOLD_OK } from './hold-hint'
import { FILMS, FULL_SHELF } from './story-films'
import { holdOk } from './story-press'
import { framed, phone, tv } from './story-rooms'
import { showStateNotice } from './show-state'
import { stateSite } from './story-show-state'
import { ANA, FILM_PAGE, SHOW, titleClient } from './story-titles'
import type { TitlePage } from './title-page'

// A title card and its sheet (#2968): the ⋯ beside the title (#2940) and a
// long press open what plays, Já vi, her stars, Minha lista and the details.
// The TV's card has no ⋯ (#3423): there OK is held.

export default { title: 'Screens/CardMenu', decorators: [framed] }

const [film, , seen] = FILMS
const press = () => undefined

/** A title on her Lista do Finder, on a shelf that is not Da sua lista. */
const listed = { ...film, watchlist: 'filmes' }
const imported = { ...film, watchlist: 'Letterboxd' }

/** The site, which keeps what she says of the one title. */
function siteOf(mark?: { rating?: number; watched?: boolean }) {
  let you = { rating: undefined, watched: false, ...mark }
  let wants = false
  const say = (notice: string, next: Partial<typeof you> = {}) => {
    you = { ...you, ...next }
    const page: TitlePage = {
      ...FILM_PAGE,
      you: FILM_PAGE.you && {
        ...FILM_PAGE.you,
        ...you,
        actions: [{ kind: wants ? 'unwant' : 'want' }],
      },
    }
    return Promise.resolve({ notice, page })
  }
  return {
    ...titleClient(FILM_PAGE),
    rateTitle: (_person: string, _film: string, rating: number) =>
      say('Nota salva.', { rating, watched: true }),
    seenTitle: () => say('Salvo como visto.', { watched: true }),
    unseeTitle: async (_person: string, _film: string, undo = false) =>
      undo
        ? say('Voltou como estava.', { watched: true, ...mark })
        : {
            ...(await say('Não vi.', { rating: undefined, watched: false })),
            undoMs: 10_000,
          },
    createList: async () => 'a1b2c3d4e5',
    titleAction: (
      _person: string,
      _film: string,
      { kind }: { kind: string },
    ) => {
      wants = kind === 'want'
      return say(wants ? 'Na sua lista para ver.' : 'Fora da sua lista.')
    },
  }
}

function Card({
  onTv,
  film: shown = film,
}: {
  onTv: boolean
  film?: typeof film
}) {
  const [client] = useState(() =>
    siteOf(
      typeof shown.seen === 'number'
        ? { rating: shown.seen, watched: true }
        : undefined,
    ),
  )
  const [followed, follow] = useState(false)
  const marks = useCardMarks(client, ANA)
  const card = marks?.film(shown) ?? shown
  return (
    <View
      className="p-4"
      style={{ width: onTv ? 212 : 176 }}
      {...{ dataSet: { storyTv: onTv || undefined } }}
    >
      <CardMenu
        film={card}
        marks={marks}
        row="para-voce"
        tv={onTv}
        select={press}
        resume={press}
      >
        {(hold) => (
          <Choice
            card
            testID="card"
            accessibilityLabel={shown.title}
            onPress={() => follow(true)}
            {...hold}
          >
            <TitleCard film={card} />
          </Choice>
        )}
      </CardMenu>
      {followed && <Text className="text-body-m text-fg">Abriu</Text>}
    </View>
  )
}

type Play = {
  canvas: { getByLabelText: (text: string) => HTMLElement }
  canvasElement: HTMLElement
  userEvent: {
    click: (element: HTMLElement) => Promise<void>
    type: (element: HTMLElement, text: string) => Promise<void>
  }
}

/** A button of the open sheet, which the Modal draws outside the canvas. */
const find = (words: string) =>
  [...document.querySelectorAll<HTMLElement>('[role="button"]')].find(
    (node) => (node.getAttribute('aria-label') ?? node.textContent) === words,
  )

/** The same, once the site has answered. */
async function button(words: string) {
  for (let i = 0; i < 60; i++) {
    const node = find(words)
    if (node) return node
    await new Promise(requestAnimationFrame)
  }
  throw new Error('No ' + words)
}

/** What the sheet says it did, which comes after the options are back. */
async function says(words: string) {
  for (let i = 0; i < 60; i++) {
    if (document.body.textContent?.includes(words)) return
    await new Promise(requestAnimationFrame)
  }
  throw new Error('The sheet did not say ' + words)
}

/** The sheet, open: its ⋯ pressed as a person presses it, or OK held. */
async function open({ canvas, canvasElement, userEvent }: Play) {
  if (document.querySelector('[data-story-tv]'))
    return holdOk(canvasElement.querySelector('[data-testid="card"]')!)
  await userEvent.click(canvas.getByLabelText('Opções: ' + film.title))
  await button('Ver detalhes')
}

/** Já vi, her stars and Minha lista answer in the open sheet. */
async function marks(play: Play) {
  const click = async (words: string) =>
    play.userEvent.click(await button(words))
  await open(play)
  await click('Já vi')
  await button('✓ Já vi')
  await click('4,5 de 5 estrelas')
  await play.userEvent.click(await button('Minha lista'))
  await button('✓ Minha lista')
  const rated = await button('4,5 de 5 estrelas')
  if (rated.getAttribute('aria-selected') !== 'true')
    throw new Error('Her Nota is not on the stars')
}

/** Já vi again is Não vi, and Desfazer brings her Nota back. */
async function unmarks({ canvas, userEvent }: Play) {
  await userEvent.click(canvas.getByLabelText('Opções: ' + seen.title))
  await userEvent.click(await button('✓ Já vi'))
  await userEvent.click(await button('Desfazer'))
  await button('✓ Já vi')
}

/** An import's list is changed at its service: the sheet says so. */
async function listedElsewhere(play: Play) {
  await open(play)
  if (!document.body.textContent?.includes('tire no Letterboxd'))
    throw new Error('The sheet did not say where to take it off')
  if (find('Minha lista') || find('✓ Minha lista'))
    throw new Error('The sheet offers to take it off')
}

async function listedAlready(play: Play) {
  await open(play)
  await button('✓ Minha lista')
}

/** The card held: the sheet opens, and the title does not. */
async function held({ canvas, canvasElement }: Play) {
  const card = canvas.getByLabelText(film.title)
  const at = { bubbles: true, cancelable: true, button: 0, detail: 1 }
  card.dispatchEvent(new MouseEvent('mousedown', at))
  await new Promise((done) => setTimeout(done, 700))
  card.dispatchEvent(new MouseEvent('mouseup', at))
  card.dispatchEvent(new MouseEvent('click', at))
  await button('Ver detalhes')
  if (canvasElement.textContent?.includes('Abriu'))
    throw new Error('The long press opened the title')
}

/** Her finger lands on the card and never on its picture, which may fail and
 * leave under it: a phone loses the tap then (#4872). */
function underFinger({ canvas }: Play) {
  const card = canvas.getByLabelText(film.title)
  const { left, top, width } = card.getBoundingClientRect()
  // The room of the ⋯ over it lets the finger through on the phone only.
  const touched = document
    .elementsFromPoint(left + width / 2, top + width / 2)
    .find((node) => card.contains(node))
  const picture = card.querySelector('img')
  if (!picture || touched === picture || !touched?.contains(picture))
    throw new Error(`The finger lands on ${touched?.outerHTML.slice(0, 120)}`)
}

/** The form of a new Lista, in the place of the options (#2986). */
async function listing(play: Play) {
  await open(play)
  await play.userEvent.click(await button('Pôr numa nova Lista'))
  await button('Criar Lista')
}

/** The new Lista holds the film, and the options say so. */
async function listsNew(play: Play) {
  await listing(play)
  const field = document.querySelector<HTMLInputElement>('input')
  if (!field) throw new Error('No field')
  await play.userEvent.type(field, 'Portos')
  await play.userEvent.click(await button('Criar Lista'))
  await button('Ver detalhes')
  await says('nova Lista “Portos”')
}

export const Phone = { ...phone, render: () => <Card onTv={false} /> }

export const PhoneListing = {
  ...phone,
  render: () => <Card onTv={false} />,
  play: listing,
}
export const TVListing = {
  ...tv,
  render: () => <Card onTv />,
  play: listing,
}
export const PhoneNewList = {
  ...phone,
  render: () => <Card onTv={false} />,
  play: listsNew,
}

export const PhoneOpen = {
  ...phone,
  render: () => <Card onTv={false} />,
  play: open,
}

export const TV = { ...tv, render: () => <Card onTv /> }

export const TVOpen = { ...tv, render: () => <Card onTv />, play: open }

export const PhoneHeld = {
  ...phone,
  render: () => <Card onTv={false} />,
  play: held,
}

export const PhoneTouched = {
  ...phone,
  render: () => <Card onTv={false} />,
  play: underFinger,
}

export const TVHeld = { ...tv, render: () => <Card onTv />, play: held }

/** The sheet closed, the remote is on the card again (#3423). A screen reader
 * is told of the held OK. */
export const TVClosed = {
  ...tv,
  render: () => <Card onTv />,
  play: async ({ canvasElement }: Play) => {
    const card = canvasElement.querySelector<HTMLElement>(
      '[data-testid="card"]',
    )!
    if (card.dataset.hint !== HOLD_OK)
      throw new Error('A screen reader hears ' + card.dataset.hint)
    // The browser's Modal gives the focus back too: only what the app asks of
    // the TV counts.
    let asked = false
    Object.assign(card, { requestTVFocus: () => (asked = true) })
    await holdOk(card)
    if (asked) throw new Error('The sheet did not keep the focus')
    for (let tries = 0; !asked || find('Ver detalhes'); tries++) {
      if (tries > 60) throw new Error('The focus did not go back to the card')
      // Back, which the Modal hears once it is the one in front.
      document.dispatchEvent(new KeyboardEvent('keyup', { key: 'Escape' }))
      await new Promise(requestAnimationFrame)
    }
  },
}

export const PhoneMarks = {
  ...phone,
  render: () => <Card onTv={false} />,
  play: marks,
}

export const TVMarks = { ...tv, render: () => <Card onTv />, play: marks }

/** A title with her Nota. */
export const PhoneUnmarks = {
  ...phone,
  render: () => <Card onTv={false} film={seen} />,
  play: unmarks,
}

export const PhoneListed = {
  ...phone,
  render: () => <Card onTv={false} film={listed} />,
  play: listedAlready,
}

export const PhoneListedElsewhere = {
  ...phone,
  render: () => <Card onTv={false} film={imported} />,
  play: listedElsewhere,
}

export const TVListedElsewhere = {
  ...tv,
  render: () => <Card onTv film={imported} />,
  play: listedElsewhere,
}

/** Explorar's grid at three to a line, the narrowest a card gets (#2940). */
function Grid({ width, onTv = false }: { width: number; onTv?: boolean }) {
  return (
    <View className="flex-row flex-wrap gap-3">
      {FULL_SHELF.map((item) => (
        <CardMenu
          key={item.id}
          film={item}
          row="explore"
          tv={onTv}
          select={press}
          resume={press}
        >
          {(hold) => (
            <Choice card width={width} testID="card" onPress={press} {...hold}>
              <TitleCard film={item} />
            </Choice>
          )}
        </CardMenu>
      ))}
    </View>
  )
}

const gridIsEven = ({ canvasElement }: { canvasElement: HTMLElement }) =>
  evenCards(canvasElement, '[data-testid="card"]')

export const PhoneGrid = {
  ...phone,
  render: () => <Grid width={114} />,
  play: gridIsEven,
}

export const TVGrid = {
  ...tv,
  render: () => <Grid width={144} onTv />,
  play: ({ canvasElement }: { canvasElement: HTMLElement }) =>
    cardsWithoutDots(canvasElement, '[data-testid="card"]'),
}

const serie = { ...SHOW, position: undefined, episode: undefined }

/** A série's card, away from Continuar assistindo. */
function Serie({ onTv }: { onTv: boolean }) {
  const [site] = useState(() => stateSite())
  const marks = useCardMarks(site.client, ANA)
  return (
    <View className="p-4" style={{ width: onTv ? 212 : 176 }}>
      <CardMenu
        film={serie}
        marks={marks}
        row="series"
        tv={onTv}
        select={press}
        resume={press}
      >
        {(hold) => (
          <Choice
            card
            testID="card"
            accessibilityLabel={serie.title}
            onPress={press}
            {...hold}
          >
            <TitleCard film={serie} />
          </Choice>
        )}
      </CardMenu>
    </View>
  )
}

/** Pausado and Larguei (#4230) answer in the open sheet: one takes the
 * other's place, and pressed again it is neither. */
const putsAside = async ({ canvasElement, userEvent }: Play) => {
  const click = async (words: string) => userEvent.click(await button(words))
  await holdOk(canvasElement.querySelector('[data-testid="card"]')!)
  await click('Larguei')
  await says(showStateNotice('left'))
  await click('✓ Larguei')
  await says(showStateNotice(null))
  await click('Pausado')
  await button('✓ Pausado')
  await button('Larguei')
  await says(showStateNotice('paused'))
}

export const PhonePaused = {
  ...phone,
  render: () => <Serie onTv={false} />,
  play: putsAside,
}

export const TVPaused = {
  ...tv,
  render: () => <Serie onTv />,
  play: putsAside,
}
