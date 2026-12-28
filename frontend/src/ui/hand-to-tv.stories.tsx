import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, userEvent, within } from 'storybook/test'
import { HandDialog } from './hand-to-tv'
import { dark } from './ds/theme-decorators'

// Ver na TV (#3768): what stands over the stopped film while a TV decides.

const meta = {
  title: 'Finder/Ver na TV',
  component: HandDialog,
  decorators: [dark],
  parameters: { axe: true },
  args: {
    shown: { step: 'wait', words: 'Esperando TV da sala…' },
    pick: fn(),
    code: fn(),
    app: fn(),
    guide: fn(),
    cast: fn(),
    answer: fn(),
    cancel: fn(),
  },
} satisfies Meta<typeof HandDialog>
export default meta
type Story = StoryObj<typeof meta>

const dialog = async (name: string) =>
  within(await within(document.body).findByRole('dialog', { name }))

export const Waiting: Story = {
  play: async ({ args }) => {
    const wait = await dialog('Esperando TV da sala…')
    await userEvent.click(wait.getByRole('button', { name: 'Cancelar' }))
    await expect(args.cancel).toHaveBeenCalledOnce()
  },
}

export const WhichTv: Story = {
  args: {
    shown: {
      step: 'ask',
      title: 'Ver em qual TV?',
      answers: [
        { id: 0, text: 'TV da sala' },
        { id: 1, text: 'TV do quarto' },
      ],
    },
  },
  play: async ({ args }) => {
    const which = await dialog('Ver em qual TV?')
    await userEvent.click(which.getByRole('button', { name: 'TV do quarto' }))
    await expect(args.answer).toHaveBeenLastCalledWith(1)
  },
}

/** A computer with the Motor do filmes (#4937): an open TV, one whose Finder is
 * closed, and the Chromecast. */
export const Tvs: Story = {
  args: {
    shown: {
      step: 'list',
      choices: [
        { route: 'finder', id: 'aabbccdd', label: 'TV do quarto · Finder' },
        {
          route: 'closed',
          service: 'TV da sala',
          label: 'TV da sala · abrir o Finder',
        },
        { route: 'cast', label: 'Chromecast pelo Chrome' },
      ],
      note: 'Procurando outras TVs ligadas nesta rede…',
    },
  },
  play: async ({ args }) => {
    const tvs = await dialog('Ver na TV')
    await userEvent.click(
      tvs.getByRole('button', { name: 'TV da sala · abrir o Finder' }),
    )
    await expect(args.pick).toHaveBeenLastCalledWith({ service: 'TV da sala' })
    await userEvent.click(
      tvs.getByRole('button', { name: 'TV do quarto · Finder' }),
    )
    await expect(args.pick).toHaveBeenLastCalledWith({ id: 'aabbccdd' })
    await userEvent.click(
      tvs.getByRole('button', { name: 'Chromecast pelo Chrome' }),
    )
    await expect(args.cast).toHaveBeenCalledOnce()
  },
}

/** No TV with Finder open, and a browser that never found the Motor. */
export const NoTvs: Story = {
  args: {
    shown: {
      step: 'list',
      choices: [
        { route: 'cast', label: 'Chromecast pelo Chrome' },
        { route: 'guide', label: 'Finder na sua TV' },
      ],
      note: 'Para abrir o Finder numa TV em que ele está fechado, use o Motor do filmes neste computador.',
    },
  },
}

/** An Android phone (#4937), after the app took the film: it waits here. */
export const LeftForTheApp: Story = {
  args: {
    shown: {
      step: 'left',
      words: 'O filme vai para a TV pelo app do Finder.',
      cast: true,
    },
  },
  play: async ({ args }) => {
    const left = await dialog('O filme vai para a TV pelo app do Finder.')
    await userEvent.click(left.getByRole('button', { name: 'Continuar aqui' }))
    await expect(args.cancel).toHaveBeenCalledOnce()
  },
}

export const GoogleCode: Story = {
  args: {
    shown: {
      step: 'code',
      title: 'Código de TV da sala',
      text: 'Digite o código de 6 letras e números que está na TV. É só desta vez neste computador. Para desfazer, abra Controlar TV.',
      wrong: true,
    },
  },
  play: async ({ args }) => {
    const code = await dialog('Código de TV da sala')
    await expect(code.getByRole('alert')).toBeVisible()
    await userEvent.type(
      code.getByLabelText('Código que está na TV'),
      'ab12cd{Enter}',
    )
    await expect(args.code).toHaveBeenLastCalledWith('ab12cd')
  },
}

/** On a title's page (#4023), where nothing plays under it. */
export const Refused: Story = {
  args: {
    shown: {
      step: 'refused',
      words: 'Na TV, escolha quem vai assistir e tente de novo.',
    },
  },
  play: async ({ args }) => {
    const refused = await dialog(
      'Na TV, escolha quem vai assistir e tente de novo.',
    )
    await userEvent.click(refused.getByRole('button', { name: 'Fechar' }))
    await expect(args.cancel).toHaveBeenCalledOnce()
  },
}

/** A TV that did not open, over the film or on a title's page, where Chrome
 * can cast. */
export const NotOpened: Story = {
  args: {
    shown: {
      step: 'ask',
      title: 'O filme não foi para a TV',
      text: 'TV da sala não respondeu. Veja se ela está ligada e na mesma rede do computador.',
      answers: [{ id: 0, text: 'Chromecast pelo Chrome' }],
    },
  },
  play: async ({ args }) => {
    const refused = await dialog('O filme não foi para a TV')
    await userEvent.click(
      refused.getByRole('button', { name: 'Chromecast pelo Chrome' }),
    )
    await expect(args.answer).toHaveBeenLastCalledWith(0)
  },
}

export const Replaces: Story = {
  args: {
    shown: {
      step: 'ask',
      title: 'Substituir o que está passando na TV?',
      text: 'Maré Baixa entra no lugar.',
      answers: [{ id: 0, text: 'Substituir na TV' }],
    },
  },
  play: async ({ args }) => {
    const replace = await dialog('Substituir o que está passando na TV?')
    await expect(replace.getByText('Maré Baixa entra no lugar.')).toBeVisible()
    await userEvent.click(
      replace.getByRole('button', { name: 'Substituir na TV' }),
    )
    await expect(args.answer).toHaveBeenLastCalledWith(0)
  },
}
