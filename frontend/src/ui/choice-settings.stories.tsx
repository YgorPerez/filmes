// Como o app escolhe (#1000): the screen at the default, with her changes,
// after a save, refused, without the engine, an elo's preview (#1300),
// for another Pessoa, and Meu gosto's link to it.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, userEvent, within } from 'storybook/test'
import { ChoiceSettingsLink, ChoiceSettingsScreen } from './choice-settings'
import { CHOICE, CHOICE_DONE, CHOICE_REFUSALS } from './choice-settings.copy'
import { AT_DEFAULT, CHANGED } from './choice-settings.fixture'
import { LinkWeightPreviewer } from './link-weight-previewer'
import { LINK_WEIGHT_PREVIEW } from './link-weight-preview.copy'
import { CAST_NONE } from './link-weight-preview.fixture'

const meta = {
  component: ChoiceSettingsScreen,
  args: { settings: AT_DEFAULT },
} satisfies Meta<typeof ChoiceSettingsScreen>

export default meta

type Story = StoryObj<typeof meta>

const fieldsOf = (canvasElement: HTMLElement, name: string) =>
  Object.fromEntries(
    new FormData(
      within(canvasElement).getByRole<HTMLFormElement>('form', { name }),
    ),
  )

/** At the default, every value picked is today's. */
const DEFAULT_FIELDS = {
  'film-min_rating': '7',
  'film-min_votes': '1000',
  'show-min_rating': '7',
  'show-min_votes': '1000',
  'link-director': '1',
  'link-writer': '0.8',
  'link-cast': '0.5',
  'link-cinematography': '0.5',
  'link-producer': '0.5',
  'link-series': '1',
  'link-creator': '1',
  'link-genre': '0.3',
  'bonus-imdb_rating': '0.3',
  'bonus-awards': '0.1',
  'bonus-curated_lists': '0.1',
  'bonus-critics': '0.1',
  'bonus-era': '0.2',
}

export const AtDefault: Story = {
  parameters: { axe: true, tapTargets: true },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByRole('button', { name: CHOICE.save }),
    ).toBeEnabled()
    await expect(
      canvas.queryByRole('button', { name: CHOICE.reset }),
    ).toBeNull()
    await expect(fieldsOf(canvasElement, CHOICE.title)).toEqual(DEFAULT_FIELDS)
    await expect(canvas.getByText(CHOICE.changed(0))).toBeVisible()
    await expect(canvas.queryByRole('form', { name: CHOICE.reset })).toBeNull()
    const director = canvas.getByRole<HTMLSelectElement>('combobox', {
      name: /Direção/,
    })
    await expect([...director.options].map((o) => o.text)).toEqual([
      'Não conta',
      'Menos',
      'Padrão',
      'Mais',
      'Bem mais',
    ])
    await expect(canvas.getByText('Mesmo diretor ou diretora.')).toBeVisible()
  },
}

export const Changed: Story = {
  args: { settings: CHANGED },
  parameters: { axe: true },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByText(CHOICE.changed(5))).toBeVisible()
    await expect(
      canvas.getByRole('button', { name: CHOICE.reset }),
    ).toBeEnabled()
    // Her values picked, and one off the steps as "Outro".
    const fields = fieldsOf(canvasElement, CHOICE.title)
    await expect(fields).toMatchObject({
      'film-min_rating': '7.5',
      'film-min_votes': '25000',
      'link-director': '2',
      'link-cast': '0.6',
      'bonus-critics': '0',
    })
    const cast = canvas.getByRole<HTMLSelectElement>('combobox', {
      name: /Elenco/,
    })
    await expect(cast.selectedOptions[0]?.text).toBe('Outro (0,6)')
    const votes = canvas.getAllByRole<HTMLSelectElement>('combobox', {
      name: /Votos mínimos/,
    })[0]!
    await expect(votes.selectedOptions[0]?.text).toBe('25.000 votos')
    await expect(
      canvas.getByRole('form', { name: CHOICE.reset }),
    ).toHaveAttribute('action', '/meu-gosto/como-escolhe/enviar')
    await expect(fieldsOf(canvasElement, CHOICE.reset)).toEqual({
      acao: 'padrao',
    })
  },
}

export const Saved: Story = {
  args: { settings: CHANGED, done: 'salvo' },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('status')).toHaveTextContent(
      CHOICE_DONE.salvo,
    )
  },
}

export const Refused: Story = {
  args: { settings: CHANGED, refusal: 'invalido' },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText(CHOICE_REFUSALS.invalido),
    ).toBeVisible()
  },
}

export const Unavailable: Story = {
  args: { settings: null },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByText(CHOICE.unavailable)).toBeVisible()
    await expect(canvas.queryByRole('form')).toBeNull()
  },
}

const previewer = fn(async () => CAST_NONE)

/** Changing an elo's step opens her top 10 now and with it; Cancelar puts
 * the saved step back (#544, #1300). */
export const PreviewsAnElo: Story = {
  decorators: [
    (Story) => (
      <LinkWeightPreviewer.Provider value={previewer}>
        <Story />
      </LinkWeightPreviewer.Provider>
    ),
  ],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const cast = canvas.getByRole<HTMLSelectElement>('combobox', {
      name: /Elenco/,
    })
    await userEvent.selectOptions(cast, '0')
    await expect(previewer).toHaveBeenCalledWith('cast', 0)
    await expect(
      await canvas.findByRole('heading', { name: 'Com Não conta' }),
    ).toBeVisible()
    await expect(canvas.getByText(/Voo Noturno/u)).toHaveTextContent('sai')
    await userEvent.click(
      canvas.getByRole('button', { name: LINK_WEIGHT_PREVIEW.cancel }),
    )
    await expect(cast.value).toBe('0.5')
    await expect(
      canvas.queryByRole('heading', { name: LINK_WEIGHT_PREVIEW.now }),
    ).toBeNull()
  },
}

/** A Dono sets them for a Pessoa she keeps: her name on top, the way back
 * to her page, and the Pessoa in the post. */
export const ForAnotherPessoa: Story = {
  args: { settings: CHANGED, other: true },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByRole('heading', { name: CHOICE.titleOf('Iara') }),
    ).toBeVisible()
    await expect(canvas.getByRole('link', { name: /Iara/ })).toHaveAttribute(
      'href',
      '/pessoas/iara',
    )
    await expect(fieldsOf(canvasElement, CHOICE.titleOf('Iara'))).toMatchObject(
      { pessoa: 'iara' },
    )
    await expect(fieldsOf(canvasElement, CHOICE.reset)).toEqual({
      acao: 'padrao',
      pessoa: 'iara',
    })
  },
}

export const LinkOnMyTaste: StoryObj<typeof ChoiceSettingsLink> = {
  render: () => <ChoiceSettingsLink />,
  play: async ({ canvasElement }) => {
    const link = within(canvasElement).getByRole('link', {
      name: /Como o app escolhe/,
    })
    await expect(link).toBeVisible()
    await expect(link).toHaveAttribute('href', '/meu-gosto/como-escolhe')
  },
}
