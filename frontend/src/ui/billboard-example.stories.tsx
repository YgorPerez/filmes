// "Ver um exemplo" (#1178): the made-up night's Cartaz `/entrar` links to,
// read-only, for a visitor and for a Dono who opened it logged in.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { BillboardExample } from './billboard-example'
import { EXAMPLE } from './billboard-example.copy'

const meta = {
  component: BillboardExample,
  parameters: { layout: 'fullscreen', axe: true, tapTargets: true },
} satisfies Meta<typeof BillboardExample>

export default meta

type Story = StoryObj<typeof meta>

export const Visitor: Story = {
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(
      page.getByRole('heading', { level: 1, name: EXAMPLE.title }),
    ).toBeVisible()
    const films = within(
      page.getByRole('region', { name: EXAMPLE.filmsLabel }),
    ).getAllByRole('heading', { level: 3 })
    await expect(films.map((film) => film.textContent)).toEqual([
      '1Sal & Ferrugem',
      '2Jardim Suspenso',
      '3Cais 2',
    ])
    // Nothing to mark or send: the way on is the sign-in.
    await expect(page.queryByRole('button')).toBeNull()
    await expect(
      canvasElement.querySelector('form, input, textarea, select, img'),
    ).toBeNull()
    await expect(
      page.getByRole('link', { name: EXAMPLE.cta.signIn }),
    ).toHaveAttribute('href', '/auth/google')
    await expect(canvasElement.querySelector('a[href="/entrar"]')).toBeTruthy()
  },
}

/** What the made-up night says: each film's facts, why each Presente would
 * like it, the Votos and the film they led to. */
export const VisitorReads: Story = {
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    const text = canvasElement.textContent
    await expect(text).toContain('2019 · 1h52 · Aventura · Comédia')
    await expect(text).toContain(
      'Iara: deu 10 de 10 a As Horas Lentas (2021), também de Helena Prado',
    )
    await expect(text).toContain('Fonte: Letterboxd da Iara')
    await expect(
      page.getAllByRole('img', { name: 'Força forte' })[0],
    ).toBeVisible()
    await expect(
      page.getAllByRole('img', { name: 'Força moderada' })[0],
    ).toBeVisible()
    // The film a line names is set apart from the scores around it.
    await expect(
      [...canvasElement.querySelectorAll('cite')].map((c) => c.textContent),
    ).toContain('As Horas Lentas')
    await expect(text).toContain('previsto · Iara 8,6 · Teo 8,1')
    await expect(text).toContain(EXAMPLE.withoutFact('Iara'))
    for (const film of EXAMPLE.films)
      for (const vote of film.votes)
        await expect(text).toContain(EXAMPLE.voteLabel(vote))
    await expect(text).toContain('Iara: sim, em 1º lugar')
    await expect(text).toContain(`${EXAMPLE.tonight.label}Sal & Ferrugem`)
    await expect(text).toContain(EXAMPLE.dropped)
    await expect(text).toContain('Esta noite é inventada')
  },
}

export const SignedIn: Story = {
  args: { signedIn: true },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    const home = page.getAllByRole('link', { name: EXAMPLE.cta.home })
    await expect(home.map((link) => link.getAttribute('href'))).toEqual([
      '/',
      '/',
    ])
    // A Dono who opened it is never led to the sign-in.
    await expect(
      canvasElement.querySelector('a[href="/auth/google"], a[href="/entrar"]'),
    ).toBeNull()
  },
}
