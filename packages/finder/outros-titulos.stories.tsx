import { useState } from 'react'
import { COUNTRY_SEARCH } from './country-search'
import { OTHER_TITLES } from './other-titles'
import { PreviewReads } from './preview-section'
import { PREVIEW } from './preview-words'
import { MANY_TITLES } from './story-other-titles'
import { find, settles } from './story-press'
import { framed, framedLargeText, framedLight, phone, tv } from './story-rooms'
import { ScreenFrame } from './story-screen'
import { OtherTitles } from './title-other-titles'

// The names of a title in other countries on the phone and the TV (#4523): long ones, Arabic, Hindi and Chinese ones,
// over a flag that is white and one that is black under the words. "Ver tudo" is a grid of the countries.

export default {
  title: 'Title page/FilmOtherTitles (app)',
  parameters: { layout: 'fullscreen' },
}

function Page({ television }: { television: boolean }) {
  const [reads] = useState(() => new Map())
  return (
    <ScreenFrame television={television} tab="today">
      <PreviewReads value={reads}>
        <OtherTitles
          client={{ otherTitles: async () => MANY_TITLES }}
          person="bruno"
          film="tt0120737"
          television={television}
        />
      </PreviewReads>
    </ScreenFrame>
  )
}

type Play = {
  canvas: {
    getByText: (words: string) => HTMLElement
    findByText: (words: string) => Promise<HTMLElement>
  }
  userEvent: {
    click: (node: Element) => Promise<void>
    type: (node: Element, words: string) => Promise<void>
  }
}

const check = (holds: boolean, otherwise: string) => {
  if (!holds) throw new Error(otherwise)
}

const ARABIC = 'منارة الرمال (الجزء 1)'

/** Every card near the screen has its title whole, and says its countries. */
const cards = async ({ canvas }: Play) => {
  await canvas.findByText('Der Sandleuchtturm')
  await canvas.findByText('Alemanha +2')
  await find(
    '[role=listitem] *',
    'Der Sandleuchtturm, Alemanha, Áustria, Suíça',
  )
  const rail = document.querySelector('[role=list]')!
  // The rail draws a card as it comes near.
  for (const { title } of MANY_TITLES.slice(0, 12)) {
    const words = await canvas.findByText(title)
    words.scrollIntoView({ inline: 'center' })
    check(words.scrollHeight <= words.clientHeight, `${title} is cut`)
    const plate = words.parentElement!
    check(
      plate.offsetHeight < plate.parentElement!.offsetHeight,
      `${title} covers its flag`,
    )
  }
  const arabic = canvas.getByText(ARABIC)
  check(
    getComputedStyle(arabic).direction === 'rtl',
    'The Arabic title does not read from the right',
  )
  rail.scrollTo({ left: 0 })
}

/** A country found without its accent, and all its titles. */
const countries = async ({ userEvent }: Play) => {
  await userEvent.click(
    await find('[role=button]', PREVIEW.allOf(OTHER_TITLES.title)),
  )
  await find('[role=dialog] [role=button]', `Egito, ${ARABIC}`)
  await find('[role=dialog] [role=button]', 'País não informado, Zandvuurtoren')
  // On the TV the field is a button that opens the keyboard.
  const closed = document.querySelector(
    `[role=button][aria-label="${COUNTRY_SEARCH.label}"]`,
  )
  if (closed) await userEvent.click(closed)
  const input = `input[aria-label="${COUNTRY_SEARCH.label}"]`
  await settles(() => check(!!document.querySelector(input), 'No field'))
  await userEvent.type(document.querySelector(input)!, 'SUICA')
  await userEvent.click(
    await find('[role=dialog] [role=button]', 'Suíça, 2 títulos'),
  )
  await find('[role=dialog] *', 'Le Phare de sable')
  await find('[role=dialog] *', 'Também: Alemanha, Áustria')
}

export const Phone = {
  ...phone,
  decorators: [framed],
  render: () => <Page television={false} />,
  play: cards,
}
export const PhoneLight = {
  ...phone,
  decorators: [framedLight],
  render: () => <Page television={false} />,
  play: cards,
}
export const PhoneLargeText = {
  ...phone,
  decorators: [framedLargeText],
  render: () => <Page television={false} />,
  play: cards,
}
export const PhoneCountries = {
  ...phone,
  decorators: [framed],
  render: () => <Page television={false} />,
  play: countries,
}
export const TV = {
  ...tv,
  decorators: [framed],
  render: () => <Page television />,
  play: cards,
}
export const TVCountries = {
  ...tv,
  decorators: [framed],
  render: () => <Page television />,
  play: countries,
}
