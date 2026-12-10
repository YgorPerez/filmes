// One film of the Cartaz: with a poster and marks, a bet without poster,
// marked Trocar, a Trocar the stars marked, and read-only once the Session
// has its Feedback; the Nota prevista line under "Por que", without one,
// with a Presente without a Fato, and six Presentes on a phone; the
// trailer played in place, as a link in the MCP Apps view, and a film without one; a synopsis only in English; a film the Dono saw before, whose
// Já visto weighs against it (VISTO ANTES on the case), the two who saw
// it on a phone's case, and four Presentes; a Série de TV, with its
// seasons and its episodes' runtime (#512); where to watch it, and no
// offer in Brazil (#482); a film a Presente nominated (#506), also
// in the closed card's header; a film on
// the Lista da Casa, with its "Queremos ver" pill (#502); the ClassInd
// badge and the compact Ficha técnica, its fold opened, and a film with
// neither (#572).
import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, within } from 'storybook/test'
import { BillboardCard } from './billboard-card'
import { APP_PICK } from './session-marks.copy'
import { MODEL } from './billboard.fixture'
import { EMPTY_DETAILS, FULL_DETAILS } from './film-details.fixture'
import type { FilmMarks } from './billboard-marks'
import type { BillboardPerson } from '@filmes/engine'
import { NO_OFFER, WITH_LOGOS } from './watch-providers.fixture'
import { CASA_LIST } from './household-list.fixture'
import { WANTED_COPY } from './household-list.copy'
import { CardWanted } from './household-list-wanted'

// A poster drawn here, so no story reaches the network for TMDB's.
const POSTER =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 2 3'%3E%3Crect width='2' height='3' fill='%23476'/%3E%3C/svg%3E"

const [FIRST, BET] = MODEL.films
const FILM = { ...FIRST!, poster: POSTER }

const [BRUNO, IARA] = MODEL.attendees

/** Four more Presentes, after Bruno and Iara, in the Session's colours. */
const MORE: BillboardPerson[] = ['Caio', 'Lia', 'Quim', 'Teo'].map(
  (name, index) => ({
    slug: name.toLowerCase(),
    name,
    label: name,
    initial: name[0]!,
    color: index + 3,
    owner: false,
  }),
)
const SIX = [BRUNO!, IARA!, ...MORE]

const NO_MARKS: FilmMarks = {
  seen: [],
  rewatch: [],
  ratings: {},
  thoughts: {},
  swap: false,
  swapWhy: null,
  never: false,
  stars: 0,
  comment: '',
}

/** The card with its marks held here, as the Cartaz holds them. */
function Marked(props: Parameters<typeof BillboardCard>[0]) {
  const [marks, setMarks] = useState(props.marks ?? NO_MARKS)
  return <BillboardCard {...props} marks={marks} onChange={setMarks} />
}

const meta = {
  component: BillboardCard,
  args: { film: FILM, people: MODEL.attendees, first: true },
} satisfies Meta<typeof BillboardCard>

export default meta

type Story = StoryObj<typeof meta>

export const WithMarks: Story = {
  render: (args) => <Marked {...args} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const swap = canvas.getByRole('button', { name: 'Trocar' })
    await userEvent.click(swap)
    await expect(swap).toHaveAttribute('aria-pressed', 'true')
  },
}

/** The closed card (#934): the case, the title, the reason, Trocar and
 * Já vi; the synopsis, the stars and the rest open from one fold. */
export const ClosedCardFold: Story = {
  args: { film: { ...FILM, synopsis: 'Um relojoeiro conserta o tempo.' } },
  render: (args) => <Marked {...args} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const synopsis = canvas.getByText('Um relojoeiro conserta o tempo.')
    await expect(synopsis).not.toBeVisible()
    await userEvent.click(canvas.getByText('Mais sobre o filme e opções'))
    await expect(synopsis).toBeVisible()
    await expect(canvas.getByRole('button', { name: '3 de 5' })).toBeVisible()
  },
}

/** On the Lista da Casa of the Session's Casa (#502): the line, and the
 * pill pressed. */
export const OnTheCasaList: Story = {
  args: {
    film: {
      ...FILM,
      id: CASA_LIST.films[0]!,
      householdList: 'na lista da Casa (Iara pôs)',
    },
  },
  decorators: [
    (Story) => (
      <CardWanted.Provider value={{ lists: [CASA_LIST], back: '/sessoes/x' }}>
        <Story />
      </CardWanted.Provider>
    ),
  ],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByText('na lista da Casa (Iara pôs)')).toBeVisible()
    await expect(
      canvas.getByRole('button', {
        name: WANTED_COPY.toggleLabel('Casa do Bruno', true),
      }),
    ).toHaveAttribute('aria-pressed', 'true')
  },
}

/** Teo nominated it on the link (#506). */
export const Nominated: Story = {
  args: { film: { ...FILM, nomination: 'indicado por Teo' } },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText('indicado por Teo'),
    ).toBeVisible()
  },
}

/** While the Session takes a reply, the nomination stays in the closed
 * card's header, outside the fold, and only there (#934). */
export const NominatedClosed: Story = {
  args: { film: { ...FILM, nomination: 'indicado por Teo' } },
  render: (args) => <Marked {...args} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByText('indicado por Teo')).toBeVisible()
    await userEvent.click(canvas.getByText('Mais sobre o filme e opções'))
    await expect(canvas.getAllByText('indicado por Teo')).toHaveLength(1)
  },
}

/** The group's Ordem put another film first; this one the app would have
 * put first (#1001): the seal on the cover and the line that says so. */
export const AppPick: Story = {
  args: { film: { ...FILM, position: 2, appPick: true } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByText(APP_PICK.seal)).toBeInTheDocument()
    await expect(canvas.getByText(APP_PICK.hint)).toBeVisible()
  },
}

/** Só o que temos let it in from the Casa's Coleção (#656). */
export const InCollection: Story = {
  args: { film: { ...FILM, collection: 'na coleção da Casa' } },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText('na coleção da Casa'),
    ).toBeVisible()
  },
}

/** An Aposta nobody has a Nota prevista for: no "previsto" line, and one
 * sentence in place of "sem fato sobre este filme" (#1349). */
export const Bet: Story = {
  args: { film: BET!, first: false },
  render: (args) => <Marked {...args} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.queryByText(/^previsto/)).toBeNull()
    await expect(
      canvas.getByText('Ninguém de gosto parecido viu ainda: é uma Aposta.'),
    ).toBeVisible()
    await expect(canvas.queryByText(/sem fato/)).toBeNull()
  },
}

export const Swapped: Story = {
  args: { marks: { ...NO_MARKS, swap: true, swapWhy: 'owner' } },
  render: (args) => <Marked {...args} />,
}

/** 2 stars turned the Trocar on, and the line under the buttons says why
 * (#326). */
export const SwappedByStars: Story = {
  args: { marks: { ...NO_MARKS, swap: true, swapWhy: 'stars', stars: 2 } },
  render: (args) => <Marked {...args} />,
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText('Trocar marcado: 2 estrelas'),
    ).toBeVisible()
  },
}

/** The Dono's Nunca mais, the first item of the card's ⋯ (#1409), turned
 * the Trocar on, and the line under the buttons says why (#400). */
export const NeverAgain: Story = {
  args: { marks: { ...NO_MARKS, swap: true, swapWhy: 'never', never: true } },
  render: (args) => <Marked {...args} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(canvas.getByLabelText(/^Mais opções para /u))
    await expect(
      canvas.getByRole('button', { name: /^Nunca mais/u }),
    ).toHaveAttribute('aria-pressed', 'true')
    await expect(canvas.getByText(/^Trocar marcado: nunca mais/u)).toBeVisible()
  },
}

/** Only Iara saw it: the cover takes JÁ VI with her initial (#272). */
export const OneSeen: Story = {
  args: { marks: { ...NO_MARKS, seen: ['iara'] } },
  render: (args) => <Marked {...args} />,
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText('Já vi: Iara'),
    ).toBeInTheDocument()
  },
}

/** Kept from the last version with 4 stars and a comment: the stars are
 * in their controls, once, and the comment stays in sight (#272). */
export const Kept: Story = {
  args: {
    film: {
      ...FILM,
      notes: { stars: 4, comments: ['a Iara riu do trailer'] },
    },
  },
  render: (args) => <Marked {...args} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByRole('button', { name: '4 de 5' }),
    ).toHaveAttribute('aria-pressed', 'true')
    await expect(canvas.queryByRole('img', { name: /estrelas/ })).toBeNull()
    await expect(canvas.getByText('a Iara riu do trailer')).toBeVisible()
  },
}

/** Once told: the past tense, and the stars given say "4 de 5" (#272).
 * Bruno, who looks, has a Nota prevista, as "Você" (#277), Iara none; a
 * tap on his name opens its hint under it. */
export const ReadOnly: Story = {
  args: { film: { ...FILM, notes: { stars: 4, comments: [] } } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByText('Por que estava na lista')).toBeVisible()
    await expect(canvas.getByText('4 de 5')).toBeVisible()
    const hint = 'pela nota de 12 pessoas de gosto parecido'
    const name = canvas.getByRole('button', { name: `Você: ${hint}` })
    await expect(canvas.getByText(hint)).not.toBeVisible()
    await userEvent.click(name)
    const popover = canvas.getByText(hint)
    await expect(popover).toBeVisible()
    const box = popover.getBoundingClientRect()
    await expect(box.top).toBeGreaterThanOrEqual(
      name.getBoundingClientRect().bottom,
    )
    await expect(box.left).toBeGreaterThanOrEqual(0)
    await expect(box.right).toBeLessThanOrEqual(window.innerWidth)
    await expect(canvas.queryByRole('button', { name: /^Iara:/ })).toBeNull()
  },
}

export const UnderSection: Story = { args: { level: 3 } }

/** Every line is its section's and nobody has a Nota prevista: the card
 * has no "Por que" of its own (#272). */
export const NoReasonOfItsOwn: Story = {
  args: {
    level: 3,
    film: { ...FILM, lines: [], predictedRatings: [], withoutFact: [] },
  },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).queryByText('Por que cada um vai gostar'),
    ).toBeNull()
  },
}

export const WithAwards: Story = {
  args: {
    film: {
      ...FILM,
      awards: ['Oscar de melhor filme', 'indicado à Palma de Ouro'],
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByText('Oscar de melhor filme')).toBeVisible()
    await expect(canvas.getByText('indicado à Palma de Ouro')).toBeVisible()
  },
}

export const WithCritics: Story = {
  args: {
    film: {
      ...FILM,
      awards: ['Oscar de melhor filme'],
      critics: ['93% no Rotten Tomatoes', 'nota 81 no Metacritic'],
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByText('Oscar de melhor filme')).toBeVisible()
    await expect(canvas.getByText('93% no Rotten Tomatoes')).toBeVisible()
    await expect(canvas.getByText('nota 81 no Metacritic')).toBeVisible()
  },
}

export const WithCuratedLists: Story = {
  args: {
    film: {
      ...FILM,
      awards: ['indicado à Palma de Ouro'],
      curatedLists: ['na Criterion Collection', 'na competição de Veneza'],
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByText('indicado à Palma de Ouro')).toBeVisible()
    await expect(canvas.getByText('na Criterion Collection')).toBeVisible()
    await expect(canvas.getByText('na competição de Veneza')).toBeVisible()
  },
}

/** The trailer plays in place on its own row (#636): nothing of YouTube
 * before the tap. */
export const WithTrailer: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByRole('button', { name: `Ver o trailer de ${FILM.title}` }),
    ).toBeVisible()
    await expect(
      canvas.getByRole('link', { name: 'Abrir no YouTube' }),
    ).toHaveAttribute('href', 'https://www.youtube.com/watch?v=hOrAsPtBr01')
    await expect(canvasElement.querySelector('iframe')).toBeNull()
  },
}

/** TMDB has no official trailer in pt-BR or English: no trailer. */
export const WithoutTrailer: Story = {
  args: { film: { ...FILM, trailer: undefined } },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).queryByRole('link', { name: 'trailer' }),
    ).toBeNull()
    await expect(
      within(canvasElement).queryByRole('button', { name: /Ver o trailer/u }),
    ).toBeNull()
  },
}

/** TMDB has no pt-BR overview: the English one, marked English for a
 * screen reader (#385). */
export const EnglishSynopsis: Story = {
  args: {
    film: {
      ...FILM,
      synopsis:
        'In a country town, a watchmaker notices the clocks in her house fall one minute behind every night.',
      synopsisLanguage: 'en',
    },
  },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByText(/watchmaker/)).toHaveAttribute(
      'lang',
      'en',
    )
  },
}

/** TMDB has no overview in pt-BR or English: no synopsis. */
export const WithoutSynopsis: Story = {
  args: { film: { ...FILM, synopsis: null } },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).queryByText(/relojoeira/)).toBeNull()
  },
}

/** Nobody has a Nota prevista yet: no "previsto" line at all (#1349). */
export const WithoutPredictedRating: Story = {
  args: { film: { ...FILM, predictedRatings: [] } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.queryByText(/^previsto/)).toBeNull()
    await expect(canvas.queryByText(/ninguém de gosto parecido/)).toBeNull()
  },
}

/** One of the two has a Nota prevista: the line names only her, the
 * number in the aisle light's ink (#263, #1349). */
export const OneOfTwoPredicted: Story = {
  args: {
    film: {
      ...FILM,
      predictedRatings: [
        { person: 'bruno', value: 8.31, text: '8,3', raters: 4 },
      ],
    },
  },
  play: async ({ canvasElement }) => {
    const line = within(canvasElement).getByText(/^previsto/)
    // Only the one with a prediction is named (the name's hint, how many
    // raters, is in the DOM for the tooltip and the screen reader).
    await expect(line.textContent).toMatch(/^previsto · Você.* 8,3$/u)
    await expect(line.textContent).not.toContain('Iara')
    await expect(within(line).getByText('8,3')).toHaveClass('text-mark-ink')
  },
}

/** Iara has no Fato but has a Nota prevista: she is in the line too. */
export const WithoutFactWithPrediction: Story = {
  args: {
    film: {
      ...BET!,
      predictedRatings: [
        { person: 'bruno', value: 7.12, text: '7,1', raters: 4 },
        { person: 'iara', value: 6.94, text: '6,9', raters: 1 },
      ],
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByRole('button', {
        name: 'Iara: pela nota de 1 pessoa de gosto parecido',
      }),
    ).toBeVisible()
    await expect(
      canvas.getByText('Iara: sem fato sobre este filme'),
    ).toBeVisible()
  },
}

/** Six Presentes, five with a Nota prevista (one of them a 10,0): the line
 * wraps inside the card and none spills out of it. */
export const ManyPresentes: Story = {
  args: {
    people: SIX,
    film: {
      ...FILM,
      withoutFact: ['quim'],
      predictedRatings: [
        { person: 'bruno', value: 8.31, text: '8,3', raters: 12 },
        { person: 'iara', value: 10, text: '10,0', raters: 3 },
        { person: 'caio', value: 7.06, text: '7,1', raters: 8 },
        { person: 'quim', value: 6.44, text: '6,4', raters: 2 },
        { person: 'teo', value: 9.15, text: '9,2', raters: 25 },
      ],
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const names = canvas.getAllByRole('button', { name: /gosto parecido/ })
    await expect(names).toHaveLength(5)
    const card = canvasElement.querySelector('article')!.getBoundingClientRect()
    for (const name of names) {
      const box = name.getBoundingClientRect()
      await expect(box.left).toBeGreaterThanOrEqual(card.left)
      await expect(box.right).toBeLessThanOrEqual(card.right)
    }
  },
}

/** Three Presentes (#1405): Bruno's only line weighs against it, Iara
 * has a reason and Teo only a Nota prevista. Each has a row, Teo's "sem
 * fato", and the count counts Iara alone. */
export const ThreePresentes: Story = {
  args: {
    people: [BRUNO!, IARA!, MORE[3]!],
    film: {
      ...FILM,
      lines: [
        {
          people: ['iara'],
          strength: 'strong',
          text: 'deu 10 de 10 a Maré Baixa',
          source: null,
          against: false,
        },
        {
          people: ['bruno'],
          strength: 'strong',
          text: 'já viu',
          source: 'Letterboxd do Bruno',
          against: true,
        },
      ],
      withoutFact: ['teo'],
      seen: ['bruno'],
      predictedRatings: [
        { person: 'iara', value: 8.31, text: '8,3', raters: 12 },
        { person: 'teo', value: 7.06, text: '7,1', raters: 4 },
      ],
    },
  },
  render: (args) => <Marked {...args} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const rows = within(
      canvas.getByRole('list', { name: 'Por que cada um vai gostar' }),
    ).getAllByRole('listitem')
    await expect(rows).toHaveLength(3)
    await expect(
      canvas.getByText('Teo: sem fato sobre este filme'),
    ).toBeVisible()
    await expect(canvas.getByText('motivo para 1 de 3')).toBeVisible()
  },
}

/** A Presente alone (#1405): "Por que você vai gostar", with no count. */
export const Alone: Story = {
  args: {
    people: [BRUNO!],
    film: {
      ...FILM,
      lines: [
        {
          people: ['bruno'],
          strength: 'strong',
          text: 'deu 10 de 10 a Maré Baixa',
          source: null,
          against: false,
        },
      ],
      predictedRatings: [
        { person: 'bruno', value: 8.31, text: '8,3', raters: 12 },
      ],
    },
  },
  render: (args) => <Marked {...args} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByText('Por que você vai gostar')).toBeVisible()
    await expect(canvas.queryByText(/^motivo para/)).toBeNull()
  },
}

/** The engine knows Bruno saw it: the case says JÁ VI with his dot, and
 * his Já visto reads "pesa contra", never a reason to like it (#272). */
export const SeenBefore: Story = {
  args: {
    film: {
      ...FILM,
      lines: [
        {
          people: ['bruno'],
          strength: 'strong',
          text: 'já viu',
          source: 'Letterboxd do Bruno',
          against: true,
        },
      ],
      seen: ['bruno'],
    },
  },
  render: (args) => <Marked {...args} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByText('pesa contra')).toBeVisible()
    // Not `toBeVisible`: the sticker comes in from transparent.
    await expect(canvas.getByText('Visto antes')).toBeInTheDocument()
    await expect(canvas.getByText('Visto antes: Você')).toBeInTheDocument()
  },
}

/** Both saw it before: VISTO ANTES with two dots, on a phone's 112px
 * case too. The stamp sticks out of the case no more than a sticker's 9px
 * on either side, inside the card's padding (#351). */
export const SeenBeforeByTwo: Story = {
  args: { film: { ...FILM, seen: ['bruno', 'iara'] } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const stamp = canvas.getByText('Visto antes')
    // Measured without the sticker's entrance, which scales it.
    stamp.style.animation = 'none'
    const box = stamp.getBoundingClientRect()
    const tape = stamp.parentElement!.getBoundingClientRect()
    await expect(box.left).toBeGreaterThanOrEqual(tape.left - 10)
    await expect(box.right).toBeLessThanOrEqual(tape.right + 10)
  },
}

/** Four Presentes: the card's actions stay in one row, Trocar, "Já vi ▾"
 * and the ⋯ (#1409), inside the card on a phone; "Já vi ▾" opens the
 * sheet with Todos first, then each name (#272). */
export const FourPresentes: Story = {
  args: { people: [BRUNO!, IARA!, ...MORE.slice(2)] },
  render: (args) => <Marked {...args} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const row = [
      canvas.getByRole('button', { name: 'Trocar' }),
      canvas.getByRole('button', { name: 'Já vi' }),
      canvas.getByLabelText(/^Mais opções para /u),
    ].map((el) => el.getBoundingClientRect())
    const card = canvasElement.querySelector('article')!.getBoundingClientRect()
    for (const box of row) {
      await expect(Math.abs(box.top - row[0]!.top)).toBeLessThan(4)
      await expect(box.left).toBeGreaterThanOrEqual(card.left)
      await expect(box.right).toBeLessThanOrEqual(card.right)
    }
    await userEvent.click(canvas.getByRole('button', { name: 'Já vi' }))
    const sheet = within(canvas.getByRole('dialog'))
    const names = sheet.getAllByRole('button', { pressed: false })
    await expect(names.map((b) => b.textContent)).toEqual([
      'Todos',
      'Você',
      'Iara',
      'Quim',
      'Teo',
    ])
  },
}

/** A film that came in with this version: NOVO on the title's row, before
 * the title, clear of the poster (#1409). */
export const NewOnTitle: Story = {
  args: { film: { ...FILM, new: true } },
  render: (args) => <Marked {...args} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const sticker = canvas.getByText('novo').getBoundingClientRect()
    const title = canvas.getByRole('heading').getBoundingClientRect()
    const poster = canvasElement
      .querySelector('article > div')!
      .getBoundingClientRect()
    await expect(sticker.left).toBeGreaterThanOrEqual(poster.right)
    await expect(sticker.right).toBeLessThanOrEqual(title.left)
  },
}

/** A Série de TV (#512): its seasons and its episodes' runtime above the
 * chips, which keep the year and the genres. */
export const Show: Story = {
  args: {
    film: {
      ...FILM,
      title: 'Vila Serena',
      originalTitle: null,
      chips: ['2019', 'Drama'],
      show: 'série · 3 temporadas · episódios de ~45 min',
    },
  },
  render: (args) => <Marked {...args} />,
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText(
        'série · 3 temporadas · episódios de ~45 min',
      ),
    ).toBeVisible()
  },
}

/** The ClassInd in the chips and the compact Ficha técnica, its fold
 * opened: the crew, the cast with photos and the tags (#572). */
export const WithDetails: Story = {
  args: { film: { ...FILM, details: FULL_DETAILS } },
  play: async ({ canvasElement }) => {
    const card = within(canvasElement)
    await expect(
      card.getByRole('img', { name: 'Classificação indicativa: 14 anos' }),
    ).toBeVisible()
    await expect(
      card.getByText(
        'Brasil, França · português brasileiro · Ana Ribeira, Bruno Seixas, Celso Duna',
      ),
    ).toBeVisible()
    await userEvent.click(card.getByText('Ficha técnica'))
    await expect(card.getByText('Direção')).toBeVisible()
    await expect(card.getByText('Dora Maré')).toBeVisible()
  },
}

/** A film the Catálogo knows nothing more of: no badge, no Ficha. */
export const WithoutDetails: Story = {
  args: { film: { ...FILM, details: EMPTY_DETAILS } },
  play: async ({ canvasElement }) => {
    const card = within(canvasElement)
    await expect(card.queryByRole('img', { name: /Classificação/ })).toBeNull()
    await expect(card.queryByText('Ficha técnica')).toBeNull()
  },
}

/** Where to watch it in Brazil, under the header (#482). */
export const WhereToWatch: Story = {
  args: { film: { ...FILM, watchProviders: WITH_LOGOS } },
  render: (args) => <Marked {...args} />,
  play: async ({ canvasElement }) => {
    const card = within(canvasElement)
    await userEvent.click(card.getByText('Mais sobre o filme e opções'))
    await expect(card.getByRole('img', { name: 'Netflix' })).toBeVisible()
  },
}

/** TMDB knows it, with no offer in Brazil. */
export const NowhereToWatch: Story = {
  args: { film: { ...FILM, watchProviders: NO_OFFER } },
}
