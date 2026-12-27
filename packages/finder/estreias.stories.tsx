import { useState } from 'react'
import { COUNTRY_SEARCH } from './country-search'
import { PreviewReads } from './preview-section'
import { PREVIEW } from './preview-words'
import { RELEASES, type FilmRelease } from './release-dates'
import { find, settles } from './story-press'
import { FELLOWSHIP_RELEASES } from './story-releases'
import { framed, framedLargeText, framedLight, phone, tv } from './story-rooms'
import { ScreenFrame } from './story-screen'
import { ForeignReleases } from './title-releases'

// The timeline of a film's releases on the phone and the TV (#4522): dozens of countries, twenty of them on one day,
// from 2001 to 2026. A date opens its countries under it, and "Ver tudo" is a grid of the countries with a search.

export default {
  title: 'Title page/FilmReleases (app)',
  parameters: { layout: 'fullscreen' },
}

function Page({
  television,
  releases = FELLOWSHIP_RELEASES,
}: {
  television: boolean
  releases?: readonly FilmRelease[]
}) {
  const [reads] = useState(() => new Map())
  return (
    <ScreenFrame television={television} tab="today">
      <PreviewReads value={reads}>
        <ForeignReleases
          client={{ foreignReleases: async () => releases }}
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
    queryByText: (words: string | RegExp) => HTMLElement | null
  }
  userEvent: {
    click: (node: Element) => Promise<void>
    type: (node: Element, words: string) => Promise<void>
    clear: (node: Element) => Promise<void>
  }
}

const check = (holds: boolean, otherwise: string) => {
  if (!holds) throw new Error(otherwise)
}

const cards = () => [
  ...document.querySelectorAll<HTMLElement>(
    '[role=list] > * > [role=listitem] [role=button]',
  ),
]

/** Each date is an item of the list, whole, and Brazil's say so. */
const timeline = async ({ canvas }: Play) => {
  await canvas.findByText('10 dez 2001')
  check(
    cards()[0]?.ariaLabel === '10 dez 2001. Pré-estreia: Reino Unido.',
    `It starts at ${cards()[0]?.ariaLabel}`,
  )
  // The dates are on one line, whether or not a year starts there.
  const top = (day: string) => canvas.getByText(day).getBoundingClientRect().top
  check(top('10 dez 2001') === top('13 dez 2001'), 'The dates are uneven')
  for (const card of cards()) {
    check(
      card.scrollHeight <= card.clientHeight,
      `${card.ariaLabel} is cut by ${card.scrollHeight - card.clientHeight}`,
    )
    const drawn = card.textContent !== ''
    const brazil = card.textContent.includes(RELEASES.brazil)
    check(
      !drawn || brazil === card.ariaLabel!.includes('Brasil'),
      `${card.ariaLabel} is marked wrong`,
    )
  }
}

/** One date opens at a time, right under the timeline. */
const opensADate = async (play: Play) => {
  const { canvas, userEvent } = play
  await timeline(play)
  const day = cards().find(({ ariaLabel }) => ariaLabel?.startsWith('19 dez'))!
  await userEvent.click(day)
  await canvas.findByText('Hungria')
  const says = (country: string) =>
    canvas.getByText(country).parentElement!.textContent
  check(says('Hungria') === 'HungriaPré-estreia · 12', says('Hungria'))
  check(says('França') === 'FrançaCinema · TP', says('França'))
  await userEvent.click(cards()[0]!)
  await canvas.findByText('Reino Unido')
  check(!canvas.queryByText('Hungria'), 'Two dates are open')
  await userEvent.click(day)
  await canvas.findByText('Hungria')
}

const FIELD = `input[aria-label="${COUNTRY_SEARCH.label}"]`

/** A country found without its accent, and all its dates. */
const countries = async ({ userEvent }: Play) => {
  await userEvent.click(
    await find('[role=button]', PREVIEW.allOf(RELEASES.title)),
  )
  await find('[role=dialog] [role=button]', 'Japão, 2 mar 2002')
  // A country's button says its date too.
  const tiles = () =>
    [...document.querySelectorAll('[role=dialog] [role=button]')].filter(
      ({ ariaLabel }) => ariaLabel?.includes(', '),
    ).length
  // On the TV the field is a button that opens the keyboard.
  const closed = document.querySelector(
    `[role=button][aria-label="${COUNTRY_SEARCH.label}"]`,
  )
  if (closed) await userEvent.click(closed)
  await settles(() => check(!!document.querySelector(FIELD), 'No field'))
  const field = document.querySelector(FIELD)!
  await userEvent.type(field, 'JAPAO')
  await settles(() => check(tiles() === 1, `${tiles()} countries`))
  await userEvent.type(field, 'x')
  await settles(() =>
    check(
      !!document
        .querySelector('[role=dialog]')
        ?.textContent.includes('Nenhum país com “JAPAOx”.'),
      'It does not say that nothing matches',
    ),
  )
  await userEvent.clear(field)
  await userEvent.click(
    await find('[role=dialog] [role=button]', 'Brasil, 3 datas'),
  )
  await find('[role=dialog] *', '14 ago 2002: Física · 12')
  await find('[role=dialog] *', '16 jan 2026: Cinema · 12')
}

export const Phone = {
  ...phone,
  decorators: [framed],
  render: () => <Page television={false} />,
  play: opensADate,
}
export const PhoneLight = {
  ...phone,
  decorators: [framedLight],
  render: () => <Page television={false} />,
  play: opensADate,
}
export const PhoneLargeText = {
  ...phone,
  decorators: [framedLargeText],
  render: () => <Page television={false} />,
  play: timeline,
}
export const PhoneCountries = {
  ...phone,
  decorators: [framed],
  render: () => <Page television={false} />,
  play: countries,
}
/** No date in Brazil: nothing says "Brasil", nor that it is missing. */
export const PhoneNoBrazil = {
  ...phone,
  decorators: [framed],
  render: () => (
    <Page
      television={false}
      releases={FELLOWSHIP_RELEASES.filter(({ code }) => code !== 'BR')}
    />
  ),
  play: async (play: Play) => {
    await timeline(play)
    check(!play.canvas.queryByText(/Brasil/), 'It names Brazil')
  },
}
export const TV = {
  ...tv,
  decorators: [framed],
  render: () => <Page television />,
  play: opensADate,
}
export const TVCountries = {
  ...tv,
  decorators: [framed],
  render: () => <Page television />,
  play: countries,
}
