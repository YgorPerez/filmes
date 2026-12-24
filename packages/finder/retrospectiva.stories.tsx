import { PersonalStatsArea } from './personal-stats-screen'
import { STATS_PAGE } from './stats-page'
import { ScreenFrame } from './story-screen'
import { framed, framedLargeText, framedLight, phone, tv } from './story-rooms'
import { ACCOUNT, TV_STATS, TV_STATS_ALONE } from './story-you'

// Retrospectiva on the phone and the TV (#2723, #3323): Ana's latest year in review, opened straight from Sua Conta's
// shortcut, in each kind and year, and the way to share it (a link on the phone, a QR on the TV).

export default {
  title: 'Screens/Retrospectiva',
  decorators: [framed],
  parameters: { layout: 'fullscreen' },
}

const press = () => undefined

/** What Storybook hands a play function, of what these use. */
type Page = {
  findByRole: (
    role: string,
    options: { name: string | RegExp },
  ) => Promise<HTMLElement>
  findByText: (text: string) => Promise<HTMLElement>
  queryByRole: (
    role: string,
    options: { name: string | RegExp },
  ) => HTMLElement | null
}
type Play = {
  canvas: Page
  userEvent: { click: (element: HTMLElement) => Promise<void> }
}

const onPhone = () => (
  <ScreenFrame television={false} tab="you">
    <PersonalStatsArea
      shortcut
      account={ACCOUNT}
      from="Sua Conta"
      back={press}
      openTitle={press}
    />
  </ScreenFrame>
)

const onTv = (stats: typeof TV_STATS) => () => (
  <ScreenFrame television tab="you">
    <PersonalStatsArea shortcut tv={stats} back={press} openTitle={press} />
  </ScreenFrame>
)

const button = (page: Page, name: string | RegExp) =>
  page.findByRole('button', { name })
const heading = (page: Page, name: string) =>
  page.findByRole('heading', { name })

const none = (page: Page, role: string, name: string | RegExp) => {
  if (page.queryByRole(role, { name }))
    throw new Error(`${String(name)} should not be here`)
}

const START = 'Sua Retrospectiva de 2026'

/** Everything first, with her Sessões at the end. */
const whole = async ({ canvas: page }: Play) => {
  await heading(page, START)
  await button(page, '✓ Tudo')
  await button(page, '✓ 2026')
  await heading(page, 'As maiores Notas')
  await heading(page, 'Séries começadas')
  await heading(page, 'Suas notas')
  await heading(page, 'Contra o IMDb')
  await heading(page, 'Progresso')
  await heading(page, 'Sessões')
}

const kindOf =
  (label: string, lead: string) =>
  async ({ canvas: page, userEvent }: Play) => {
    await userEvent.click(await button(page, label))
    await button(page, '✓ ' + label)
    await page.findByText(lead)
    await heading(page, 'As maiores Notas')
  }

const shows = async (play: Play) => {
  await kindOf(
    'Séries',
    'O seu 2026, contado pelas séries que você viu com data.',
  )(play)
  none(play.canvas, 'heading', 'Sessões')
}

/** The kind goes along to another year; there, no anime. */
const empty = async (play: Play) => {
  const { canvas: page, userEvent } = play
  await userEvent.click(await button(page, 'Anime'))
  await heading(page, 'As maiores Notas')
  await userEvent.click(await button(page, '2025'))
  await heading(page, 'Sua Retrospectiva de 2025')
  await page.findByText('Você não tem nenhum anime com data em 2025.')
  await button(page, '✓ Anime')
  none(page, 'button', /^Compartilhar/)
}

export const Phone = { ...phone, render: onPhone, play: whole }
export const PhoneFilms = {
  ...phone,
  render: onPhone,
  play: kindOf(
    'Filmes',
    'O seu 2026, contado pelos filmes que você viu com data.',
  ),
}
export const PhoneShows = { ...phone, render: onPhone, play: shows }
export const PhoneAnime = {
  ...phone,
  render: onPhone,
  play: kindOf(
    'Anime',
    'O seu 2026, contado pelos animes que você viu com data.',
  ),
}
export const PhoneEmpty = { ...phone, render: onPhone, play: empty }

/** A bar opens its posters; a whole list opens over the page, and Back finds the same bar. */
export const PhoneBack = {
  ...phone,
  render: onPhone,
  play: async ({ canvas: page, userEvent }: Play) => {
    await userEvent.click(await button(page, 'Abril: 13 títulos'))
    await userEvent.click(
      await button(page, STATS_PAGE.allOf('Abril: 13 títulos')),
    )
    await heading(page, 'Abril: 13 títulos')
    await userEvent.click(
      await button(page, 'Voltar para Retrospectiva de 2026'),
    )
    await heading(page, START)
    await button(page, STATS_PAGE.allOf('Abril: 13 títulos'))
  },
}
export const PhoneLight = {
  ...phone,
  decorators: [framedLight],
  render: onPhone,
}
export const PhoneLargeText = {
  ...phone,
  decorators: [framedLargeText],
  render: onPhone,
}

const focused = (name: string) => {
  const here = document.activeElement?.textContent
  if (here !== name) throw new Error(`The remote is on ${here}, not ${name}`)
}

export const TV = { ...tv, render: onTv(TV_STATS), play: whole }

/** The remote stays on the kind and on the year she chose. */
export const TVShows = {
  ...tv,
  render: onTv(TV_STATS),
  play: async (play: Play) => {
    const { canvas: page, userEvent } = play
    await shows(play)
    focused('✓ Séries')
    await userEvent.click(await button(page, '2025'))
    await heading(page, 'Sua Retrospectiva de 2025')
    await heading(page, 'As maiores Notas')
    focused('✓ 2025')
    await button(page, '✓ Séries')
  },
}
export const TVEmpty = {
  ...tv,
  render: onTv(TV_STATS),
  play: async (play: Play) => {
    await empty(play)
    focused('✓ 2025')
  },
}

/** Without a Conta: the same page of her own, with nothing to share. */
export const TVWithoutAccount = {
  ...tv,
  render: onTv(TV_STATS_ALONE),
  play: async (play: Play) => {
    await whole(play)
    none(play.canvas, 'button', /^Compartilhar/)
  },
}
