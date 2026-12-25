import { PersonalArea } from './personal-screens'
import { PersonalStatsArea } from './personal-stats-screen'
import { STATS_LISTS } from './stats-lists'
import { STATS_PAGE } from './stats-page'
import { ScreenFrame } from './story-screen'
import { framed, framedLargeText, framedLight, phone, tv } from './story-rooms'
import { ACCOUNT, TV_STATS } from './story-you'

// Estatísticas on the phone and the TV (#3195): the site's page of one Pessoa, whole, and the Pessoas side by side. The
// phone reads it as her Conta; the TV, as the Casa's profile.

export default {
  title: 'Screens/Estatisticas',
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
  findByTestId: (id: string) => Promise<HTMLElement>
}
type Play = {
  canvas: Page
  userEvent: { click: (element: HTMLElement) => Promise<void> }
}

const onPhone = () => (
  <ScreenFrame television={false} tab="you">
    <PersonalArea
      initial={{ person: 'ana', kind: 'stats' }}
      viewer="ana"
      friendsOnly={false}
      account={ACCOUNT}
      openUrl={press}
      back={press}
      accountChanged={press}
      openTitle={press}
      explore={press}
    />
  </ScreenFrame>
)

const onTv = () => (
  <ScreenFrame television tab="you">
    <PersonalStatsArea
      tv={TV_STATS}
      back={press}
      openTitle={press}
      explore={press}
    />
  </ScreenFrame>
)

const button = (page: Page, name: string | RegExp) =>
  page.findByRole('button', { name })

/** The posters of the chosen part are the ones with its "Ver todos". */
const behind = (page: Page, caption: string) =>
  button(page, STATS_PAGE.allOf(caption))

export const Phone = {
  ...phone,
  render: onPhone,
  /** A tap shows what is behind a bar and a number, in place. */
  play: async ({ canvas: page, userEvent }: Play) => {
    await behind(page, 'Novembro: 21 títulos')
    await userEvent.click(await button(page, 'Abril: 13 títulos'))
    await behind(page, 'Abril: 13 títulos')
    await userEvent.click(await button(page, '187 filmes'))
    await behind(page, '187 filmes')
  },
}

/** Who appears most and the rings; a whole list opens over the page, and Back finds it as it was. */
export const PhoneLists = {
  ...phone,
  render: onPhone,
  play: async ({ canvas: page, userEvent }: Play) => {
    await userEvent.click(await button(page, /^Agnès Varda/))
    await behind(page, 'Agnès Varda: 7 títulos, média 4,1 de 5 estrelas')
    await userEvent.click(
      await button(page, 'Maiores notas do IMDb: 32 de 250'),
    )
    await behind(page, 'Maiores notas do IMDb: faltam 218')
    await userEvent.click(await behind(page, 'Diretores'))
    await userEvent.click(await button(page, /^Hayao Miyazaki/))
    await button(page, STATS_LISTS.gallery)
    await userEvent.click(await button(page, 'Voltar para Diretores'))
    await userEvent.click(await button(page, 'Voltar para Estatísticas'))
    await behind(page, 'Agnès Varda: 7 títulos, média 4,1 de 5 estrelas')
  },
}

/** The line of each month (#3496): Sempre opens on its last, and a month is chosen by a touch or by the finger along the
 * line. */
export const PhoneTrend = {
  ...phone,
  render: onPhone,
  play: async ({ canvas: page, userEvent }: Play) => {
    await page.findByRole('slider', { name: 'Mês a mês' })
    await page.findByText('Novembro de 2026: 21 filmes e 0 séries')
    await userEvent.click(await button(page, '2025'))
    await page.findByText(
      'Dezembro de 2025: 12 filmes, 2 séries e 14 episódios',
    )
    const line = await page.findByRole('slider', { name: 'Mês a mês' })
    // The line is measured before it takes a finger.
    const mark = await page.findByTestId('trend-mark')
    const { left, width } = line.getBoundingClientRect()
    /** The finger over the middle of one of the twelve months. */
    const finger = (type: string, month: number) =>
      mark.dispatchEvent(
        new MouseEvent(type, {
          bubbles: true,
          buttons: type === 'mouseup' ? 0 : 1,
          clientX: left + (width * (month - 0.5)) / 12,
          clientY: mark.getBoundingClientRect().top,
        }),
      )
    finger('mousedown', 4)
    finger('mouseup', 4)
    await page.findByText('Abril de 2025: 12 filmes, 1 série e 7 episódios')
    finger('mousedown', 4)
    finger('mousemove', 5)
    finger('mousemove', 6)
    await page.findByText('Junho de 2025: 6 filmes, 2 séries e 14 episódios')
    finger('mouseup', 6)
    await page.findByText('Junho de 2025: 6 filmes, 2 séries e 14 episódios')
  },
}

/** A year has its days, and the whole list its posters with the day of each. */
export const PhoneYear = {
  ...phone,
  render: onPhone,
  play: async ({ canvas: page, userEvent }: Play) => {
    await userEvent.click(await button(page, '2025'))
    await userEvent.click(await button(page, 'Dias'))
    await behind(page, '16 de novembro: 4 títulos')
  },
}

export const PhoneWholeList = {
  ...phone,
  render: onPhone,
  play: async ({ canvas: page, userEvent }: Play) => {
    await userEvent.click(await button(page, /na frente da tela/))
    await page.findByRole('heading', { name: STATS_PAGE.everything })
  },
}

/** Every list of her progress, the finished one by its ring. */
export const PhoneProgress = {
  ...phone,
  render: onPhone,
  play: async ({ canvas: page, userEvent }: Play) => {
    await userEvent.click(await behind(page, STATS_LISTS.progress))
    await button(page, 'Toy Story: 4 de 4')
  },
}

/** Side by side (#3196): what is behind each one's bar comes from her own page. */
export const PhoneCompare = {
  ...phone,
  render: onPhone,
  play: async ({ canvas: page, userEvent }: Play) => {
    await userEvent.click(await button(page, 'Iara'))
    await page.findByRole('heading', { name: 'Notas' })
    await userEvent.click(await button(page, /^Iara: 74 filmes/))
    await page.findByRole('heading', { name: 'Sessões do grupo' })
    await button(page, /^5 títulos escolhidos/)
  },
}

/** Little to count: another's page, with her two films. */
export const PhoneLittle = {
  ...phone,
  render: onPhone,
  play: async ({ canvas: page, userEvent }: Play) => {
    await userEvent.click(await button(page, 'Iara'))
    await page.findByRole('heading', { name: 'Notas' })
    await userEvent.click(await button(page, '✓ Ana'))
    await behind(page, 'Diretores')
    await page.findByRole('heading', { name: 'Estatísticas de Iara' })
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

export const TV = {
  ...tv,
  render: onTv,
  /** The remote chooses a bar by standing on it. */
  play: async ({ canvas: page }: Play) => {
    const april = await button(page, 'Abril: 13 títulos')
    april.focus()
    await behind(page, 'Abril: 13 títulos')
    const ring = await button(page, 'Oscar de melhor filme: 9 de 98')
    ring.focus()
    await behind(page, 'Oscar de melhor filme: faltam 89')
    ;(await button(page, 'Voltar para Você')).focus()
  },
}

/** Where Android takes the remote from the piece it is on (`FocusFinder`): of the pieces on that side and in the same
 * band, the nearest. */
function remote(way: 'left' | 'right') {
  const here = document.activeElement!
  const from = here.getBoundingClientRect()
  const [next] = [...document.querySelectorAll<HTMLElement>('[tabindex="0"]')]
    .map((piece) => ({ piece, box: piece.getBoundingClientRect() }))
    .filter(
      ({ piece, box }) =>
        piece !== here &&
        box.width > 0 &&
        box.top < from.bottom &&
        box.bottom > from.top,
    )
    .map(({ piece, box }) => ({
      piece,
      far: way === 'left' ? from.left - box.right : box.left - from.right,
    }))
    // Side by side, but for a fraction of a pixel.
    .filter(({ far }) => far > -1)
    .sort((a, b) => a.far - b.far)
  if (!next) throw new Error('Nothing to the ' + way)
  next.piece.focus()
}

/** The line of each month (#3496): Left and Right go one month at a time, each with its numbers over the line. */
export const TVTrend = {
  ...tv,
  render: onTv,
  play: async ({ canvas: page }: Play) => {
    const last = 'Novembro de 2026: 21 filmes e 0 séries'
    ;(await button(page, last)).focus()
    await page.findByText(last)
    for (const [way, said] of [
      ['left', 'Outubro de 2026: 18 filmes e 0 séries'],
      ['left', 'Setembro de 2026: 6 filmes, 1 série e 7 episódios'],
      ['left', 'Agosto de 2026: 12 filmes e 0 séries'],
      ['right', 'Setembro de 2026: 6 filmes, 1 série e 7 episódios'],
    ] as const) {
      remote(way)
      await page.findByText(said)
    }
  },
}

export const TVYear = {
  ...tv,
  render: onTv,
  play: async ({ canvas: page, userEvent }: Play) => {
    await userEvent.click(await button(page, '2025'))
    await userEvent.click(await button(page, 'Dias'))
    ;(await button(page, '9 de novembro: 1 título')).focus()
    await page.findByText('9 de novembro: 1 título')
  },
}

export const TVWholeList = {
  ...tv,
  render: onTv,
  play: async ({ canvas: page, userEvent }: Play) => {
    await userEvent.click(await button(page, /na frente da tela/))
    await page.findByRole('heading', { name: STATS_PAGE.everything })
  },
}

/** Two on the TV, side by side. */
export const TVCompare = {
  ...tv,
  render: onTv,
  play: PhoneCompare.play,
}

const openHousehold = async ({ canvas: page, userEvent }: Play) => {
  await userEvent.click(await button(page, /^Casa Moreira/))
  await button(page, /^Retrospectiva de/)
  await userEvent.click(await button(page, /^Iara: 2 títulos/))
}

/** The Casa's (#3196): what its Sessões chose. */
export const PhoneHousehold = {
  ...phone,
  render: onPhone,
  play: openHousehold,
}

export const TVHousehold = { ...tv, render: onTv, play: openHousehold }

/** Another year of the Casa's Retrospectiva (#3325), in place. */
const otherYear = async ({ canvas: page, userEvent }: Play) => {
  await page.findByRole('heading', { name: 'Retrospectiva de 2026' })
  await userEvent.click(await button(page, '2025'))
  await page.findByRole('heading', { name: 'Retrospectiva de 2025' })
  await button(page, '✓ 2025')
  await button(page, '2026')
}

/** The Casa's Retrospectiva. */
export const PhoneHouseholdReview = {
  ...phone,
  render: onPhone,
  play: async (play: Play) => {
    await openHousehold(play)
    const { canvas: page, userEvent } = play
    await userEvent.click(await button(page, /^Retrospectiva de/))
    await page.findByRole('heading', { name: 'Satisfação no fim do ano' })
    await button(page, 'Compartilhar link')
    await otherYear(play)
  },
}

export const TVHouseholdReview = {
  ...tv,
  render: onTv,
  play: async (play: Play) => {
    await openHousehold(play)
    const { canvas: page, userEvent } = play
    await userEvent.click(await button(page, /^Retrospectiva de/))
    await page.findByRole('heading', { name: 'Satisfação no fim do ano' })
    await otherYear(play)
  },
}
