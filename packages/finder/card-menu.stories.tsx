import { View } from 'react-native'
import { useCardMarks } from './card-marks'
import { CardMenu, TitleCard } from './cinema'
import { FILMS } from './story-films'
import { framed, phone, tv } from './story-rooms'
import { ANA, FILM_PAGE, titleClient } from './story-titles'
import type { TitlePage } from './title-page'

// The ⋯ of a title card (#1973): on the phone it sits on the poster, on
// the TV under it; open, it offers what plays, the details, her Já vi and
// Quero ver (#2806) and Fechar.

export default { title: 'Screens/CardMenu', decorators: [framed] }

const [film, , seen] = FILMS
const press = () => undefined

/** Her page after Quero ver: the title is on her list. */
const page: TitlePage = {
  ...FILM_PAGE,
  you: FILM_PAGE.you && { ...FILM_PAGE.you, actions: [{ kind: 'unwant' }] },
}
const client = {
  ...titleClient(page),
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
        <TitleCard film={card} />
        {!onTv && (
          <CardMenu
            film={card}
            marks={marks}
            row="para-voce"
            tv={false}
            select={press}
            resume={press}
          />
        )}
      </View>
      {onTv && (
        <CardMenu
          film={card}
          marks={marks}
          row="para-voce"
          tv
          select={press}
          resume={press}
        />
      )}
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
