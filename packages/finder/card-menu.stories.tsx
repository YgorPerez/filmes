import { View } from 'react-native'
import { useCardMarks } from './card-marks'
import { CardMenu, TitleCard } from './cinema'
import { Choice } from './access'
import { evenCards } from './story-cards'
import { FILMS, FULL_SHELF } from './story-films'
import { framed, phone, tv } from './story-rooms'
import { ANA, FILM_PAGE, titleClient } from './story-titles'
import type { TitlePage } from './title-page'

// The ⋯ of a title card (#1973), beside its title (#2940); open, it offers what plays, the details, her Já vi and
// Quero ver (#2806) and Fechar.

export default { title: 'Screens/CardMenu', decorators: [framed] }

const [film, , seen] = FILMS
const press = () => undefined

/** A title on her Lista do Finder, on a shelf that is not Da sua lista. */
const listed = { ...film, watchlist: 'filmes' }
const imported = { ...film, watchlist: 'Letterboxd' }

/** Her page after Quero ver: the title is on her list. */
const page: TitlePage = {
  ...FILM_PAGE,
  you: FILM_PAGE.you && { ...FILM_PAGE.you, actions: [{ kind: 'unwant' }] },
}
const unrated: TitlePage = {
  ...page,
  you: page.you && { ...page.you, rating: undefined, watched: false },
}
const client = {
  ...titleClient(unrated),
  seenTitle: async () => ({
    notice: 'Salvo como visto.',
    page: { ...unrated, you: unrated.you && { ...unrated.you, watched: true } },
  }),
  titleAction: async () => ({ notice: 'Na sua lista para ver.', page }),
}

function Card({
  onTv,
  film: shown = film,
}: {
  onTv: boolean
  film?: typeof film
}) {
  const marks = useCardMarks(client, ANA)
  const card = marks?.film(shown) ?? shown
  return (
    <View className="p-4" style={{ width: onTv ? 212 : 176 }}>
      <View>
        <View className="p-1.5">
          <TitleCard film={card} menu />
        </View>
        <CardMenu
          film={card}
          marks={marks}
          row="para-voce"
          tv={onTv}
          select={press}
          resume={press}
        />
      </View>
      {marks?.scale}
    </View>
  )
}

type Play = {
  canvas: { getByLabelText: (text: string) => HTMLElement }
  userEvent: { click: (element: HTMLElement) => Promise<void> }
}

/** An option of the open menu, which the Modal draws outside the canvas. */
function option(text: string) {
  const node = [...document.querySelectorAll('[role="menuitem"]')].find(
    (item) => item.textContent === text,
  )
  if (!(node instanceof HTMLElement)) throw new Error('No ' + text)
  return node
}

/** Quero ver answers in the open menu, with its new state. */
async function wants(play: Play) {
  await open(play)
  await play.userEvent.click(option('Quero ver'))
  option('✓ Quero ver')
}

/** Já vi closes the menu and opens her scale of Notas. On the phone only:
 * the TV gives the focus back with a call the browser does not have. */
async function rates(play: Play) {
  await open(play)
  await play.userEvent.click(option('Já vi'))
  if (!document.body.textContent?.includes('Avaliando como Ana'))
    throw new Error('The scale did not open')
}

/** The scale also takes a Já vi without a Nota (#2841). */
async function ratesNothing(play: Play) {
  await rates(play)
  const press = await waited('Vi sem nota')
  await play.userEvent.click(press)
  await play.userEvent.click(
    play.canvas.getByLabelText('Opções: ' + film.title),
  )
  option('✓ Já vi')
}

/** A button of the scale, once her page has answered. */
async function waited(text: string) {
  for (let i = 0; i < 50; i++) {
    const node = [...document.querySelectorAll('[role="button"]')].find(
      (item) => item.textContent === text,
    )
    if (node instanceof HTMLElement) return node
    await new Promise(requestAnimationFrame)
  }
  throw new Error('No ' + text)
}

/** On her list as the card says it, in any row (#2841). */
async function listedAlready(play: Play) {
  await open(play)
  option('✓ Quero ver')
}

/** An import's list is changed at its service: the menu says so. */
async function listedElsewhere(play: Play) {
  await listedAlready(play)
  await play.userEvent.click(option('✓ Quero ver'))
  if (!document.body.textContent?.includes('tire no Letterboxd'))
    throw new Error('The menu did not say where to take it off')
  option('✓ Quero ver')
}

/** The menu, open: its trigger pressed as a person presses it. A press
 * is a discrete event, so React has drawn the menu when the click returns. */
async function open({ canvas, userEvent }: Play) {
  await userEvent.click(canvas.getByLabelText('Opções: ' + film.title))
  if (!document.body.textContent?.includes('Ver detalhes'))
    throw new Error('The menu did not open')
}

export const Phone = { ...phone, render: () => <Card onTv={false} /> }

export const PhoneOpen = {
  ...phone,
  render: () => <Card onTv={false} />,
  play: open,
}

export const TV = { ...tv, render: () => <Card onTv /> }

export const TVOpen = { ...tv, render: () => <Card onTv />, play: open }

export const PhoneWants = {
  ...phone,
  render: () => <Card onTv={false} />,
  play: wants,
}

export const TVWants = { ...tv, render: () => <Card onTv />, play: wants }

export const PhoneRates = {
  ...phone,
  render: () => <Card onTv={false} />,
  play: rates,
}

/** A title with her Nota: Já vi says it, and Quero ver stays out. */
export const PhoneSeen = {
  ...phone,
  render: () => <Card onTv={false} film={seen} />,
  play: ({ canvas, userEvent }: Play) =>
    userEvent.click(canvas.getByLabelText('Opções: ' + seen.title)),
}

export const PhoneListed = {
  ...phone,
  render: () => <Card onTv={false} film={listed} />,
  play: listedAlready,
}

export const TVListed = {
  ...tv,
  render: () => <Card onTv film={listed} />,
  play: listedAlready,
}

export const PhoneListedElsewhere = {
  ...phone,
  render: () => <Card onTv={false} film={imported} />,
  play: listedElsewhere,
}

export const PhoneSeenWithoutRating = {
  ...phone,
  render: () => <Card onTv={false} />,
  play: ratesNothing,
}

/** Explorar's grid at three to a line, the narrowest a card gets (#2940). */
function Grid({ width, onTv = false }: { width: number; onTv?: boolean }) {
  return (
    <View className="flex-row flex-wrap gap-3">
      {FULL_SHELF.map((item) => (
        <View key={item.id} className="pb-1">
          <Choice card width={width} testID="card" onPress={press}>
            <TitleCard film={item} menu />
          </Choice>
          <CardMenu
            film={item}
            row="explore"
            tv={onTv}
            select={press}
            resume={press}
          />
        </View>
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
  play: gridIsEven,
}
