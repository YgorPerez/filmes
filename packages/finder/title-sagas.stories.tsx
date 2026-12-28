import { Text } from 'react-native'
import { useState } from 'react'
import { framed, framedLargeText, phone, tv } from './story-rooms'
import { find, onTv, settles } from './story-press'
import { SAGAS_OF_FAROL, SHORT_SAGA } from './story-sagas'
import { ScreenFrame } from './story-screen'
import { TitleSagas } from './title-sagas'
import type { SeenMark } from './title-card'

// "Sagas e coleções" on the phone and the TV (#4535): the rail opens at this
// title, each chip opens another, and "Ver tudo" has the saga in a grid.

export default {
  title: 'Title page/Sagas (app)',
  decorators: [framed],
  parameters: { layout: 'fullscreen' },
}

function Page({
  television,
  sagas = SAGAS_OF_FAROL,
  mark = null,
}: {
  television: boolean
  sagas?: typeof SAGAS_OF_FAROL
  mark?: SeenMark | null
}) {
  const [opened, open] = useState<string>()
  return (
    <ScreenFrame television={television} tab="today">
      <TitleSagas
        sagas={sagas}
        mark={mark}
        television={television}
        open={({ title }) => open(title)}
      />
      <Text className="text-body-m text-fg">
        {opened ? `Abriu: ${opened}` : 'Depois da seção'}
      </Text>
    </ScreenFrame>
  )
}

type Play = {
  canvas: {
    findByText: (words: string) => Promise<HTMLElement>
    queryByText: (words: string | RegExp) => HTMLElement | null
    getByText: (words: string) => HTMLElement
    getByLabelText: (words: string | RegExp) => HTMLElement
    queryByLabelText: (words: string | RegExp) => HTMLElement | null
  }
  canvasElement: HTMLElement
  userEvent: { click: (node: Element) => Promise<void> }
}

const check = (holds: boolean, otherwise: string) => {
  if (!holds) throw new Error(otherwise)
}

/** The card of this title is whole on the screen. */
const opensAt = (canvas: Play['canvas'], place: string) =>
  settles(() => {
    const { left, right } = canvas.getByText(place).getBoundingClientRect()
    check(left >= 0 && right <= innerWidth, `${place} is at ${left}`)
  })

/** The posters of the long saga that the page has asked for. */
const asked = (root: ParentNode) =>
  new Set(
    [...root.querySelectorAll('img')].flatMap(
      ({ src }) => /#ilha-\d+/.exec(src) ?? [],
    ),
  ).size

const sagas = async ({ canvas, canvasElement, userEvent }: Play) => {
  await canvas.findByText('Sagas e coleções')
  await opensAt(canvas, '2 · Este')
  check(
    !!canvas.queryByLabelText('1, Cais (2008), Já vi · 4 de 5 estrelas'),
    'Her mark is not said',
  )
  await userEvent.click(canvas.getByText('Universo das Ilhas do Norte'))
  await opensAt(canvas, '21 · Este')
  check(!!canvas.queryByLabelText(/^42, Ilha 42/), 'The remote stops short')
  await settles(() => check(asked(canvasElement) > 0, 'No poster'))
  check(asked(canvasElement) < 30, `${asked(canvasElement)} posters asked for`)

  await userEvent.click(
    await find('[role=button]', 'Ver tudo: Sagas e coleções'),
  )
  const sheet = () => document.querySelector('[role=dialog]')!
  await settles(() => check(asked(sheet()) > 0, 'No poster in the grid'))
  check(asked(sheet()) < 41, 'The grid asked for every poster')
  check(sheet().textContent.includes('Universo das Ilhas do Norte'), 'No name')
  check(!sheet().textContent.includes('Sagas e coleções'), 'Two titles')
  const last = [...sheet().querySelectorAll('[aria-label]')].at(-1)!
  last.scrollIntoView()
  await settles(() =>
    check(!!sheet().querySelector('img[src$="#ilha-42"]'), 'No last poster'),
  )
}

export const Phone = {
  ...phone,
  render: () => <Page television={false} />,
  play: sagas,
}
export const TV = {
  ...tv,
  render: () => <Page television />,
  play: (play: Play) => onTv(() => sagas(play)),
}

/** The card opens its title, and this one leads nowhere. */
const opens = async ({ canvas, userEvent }: Play) => {
  check(!canvas.queryByText('Sagas e coleções'), 'A title over one saga')
  await canvas.findByText('Trilogia da Maré')
  const own = canvas.getByLabelText(/este título$/)
  check(own.getAttribute('role') !== 'button', 'This title is a button')
  await userEvent.click(canvas.getByLabelText(/^3, Milagres/))
  await canvas.findByText('Abriu: Milagres de Domingo')
}
/** One saga: its name, and no chips. */
export const PhoneOne = {
  ...phone,
  render: () => <Page television={false} sagas={[SHORT_SAGA]} />,
  play: opens,
}
export const TVOne = {
  ...tv,
  render: () => <Page television sagas={[SHORT_SAGA]} />,
  play: opens,
}

/** She has just given this title a Nota: its card says it. */
export const PhoneMarked = {
  ...phone,
  render: () => <Page television={false} sagas={[SHORT_SAGA]} mark={10} />,
  play: async ({ canvas }: Play) => {
    await canvas.findByText('2 · Este')
    canvas.getByLabelText(/^2, .*5 de 5 estrelas, este título$/)
  },
}

/** The words of a card stay in it at the largest font. */
export const PhoneLargeText = {
  ...phone,
  decorators: [framedLargeText],
  render: () => <Page television={false} sagas={[SHORT_SAGA]} />,
  play: async ({ canvas }: Play) => {
    await settles(() => {
      const card = canvas.getByLabelText(/^1, Cais/).getBoundingClientRect()
      const after = canvas.getByText('Depois da seção').getBoundingClientRect()
      check(card.bottom <= after.top, 'A card stands over what comes next')
    })
  },
}
