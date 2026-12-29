import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fireEvent, userEvent, waitFor, within } from 'storybook/test'
import { PADRAO } from '@filmes/finder/subtitle-appearance'
import { PlaybackSettings } from '../audio-profile-page'
import { onScreen } from './screen.fixture'
import { PLAYBACK_PROFILE } from './shared-household.fixture'

// `/reproducao`, Bruno's playback preferences: audio, subtitles and their
// look, video and episodes, then what this browser keeps.

export default {
  title: 'Screens/Reproducao',
  component: PlaybackSettings,
  ...onScreen('/reproducao'),
  args: {
    profile: { person: 'bruno', name: 'Bruno', profile: PLAYBACK_PROFILE },
    other: false,
  },
} satisfies Meta<typeof PlaybackSettings>

export const Web: StoryObj<typeof PlaybackSettings> = {}

/** Her audio in order, and "Só estes" on for it alone (#3937). */
export const OnlyThese: StoryObj<typeof PlaybackSettings> = {
  parameters: { axe: true },
  args: {
    profile: {
      person: 'bruno',
      name: 'Bruno',
      profile: {
        ...PLAYBACK_PROFILE,
        audioLanguages: ['pt-BR', 'original', 'en'],
        onlyAudioLanguages: true,
      },
    },
  },
  play: async ({ canvasElement }) => {
    const panel = (name: string) =>
      within(within(canvasElement).getByRole('region', { name }))
    const audio = panel('Áudio')
    await expect(
      audio
        .getAllByRole('listitem')
        .map((item) => item.firstChild?.textContent),
    ).toEqual(['1. Português (Brasil)', '2. Áudio original', '3. Inglês'])
    await expect(audio.getByRole('checkbox')).toBeChecked()
    await expect(
      panel('Legendas').getByRole('checkbox', { name: /^Só estes/ }),
    ).not.toBeChecked()
  },
}

/** A tap on a yes or no does not wait for a second one (#4814): its box and
 * its label, and nothing else of the page, give up the double-tap zoom. */
export const QuickTaps: StoryObj<typeof PlaybackSettings> = {
  play: async ({ canvasElement }) => {
    const boxes = within(canvasElement).getAllByRole('checkbox')
    await expect(boxes).toHaveLength(7)
    const targets = boxes.flatMap((box) => [box.closest('label'), box])
    const quick = [...document.querySelectorAll('*')].filter(
      (element) => getComputedStyle(element).touchAction !== 'auto',
    )
    await expect(quick).toEqual(targets)
    await expect(
      quick.map((element) => getComputedStyle(element).touchAction),
    ).toEqual(targets.map(() => 'manipulation'))
  },
}

const preview = (inside: HTMLElement) =>
  within(inside).getByRole('img', { name: /^Prévia da legenda/ })
const cueSize = (picture: HTMLElement) =>
  Number.parseFloat(
    getComputedStyle(picture.querySelector('[data-cue]')!).fontSize,
  )

/** Personalizar (#3369): a sheet on the phone, a dialog on the desktop. The
 * preview keeps its place while the choices scroll under it, and each one
 * changes it at once. */
export const Customize: StoryObj<typeof PlaybackSettings> = {
  parameters: { axe: true },
  play: async ({ canvasElement }) => {
    await userEvent.click(
      within(canvasElement).getByRole('button', { name: 'Personalizar' }),
    )
    const dialog = await within(document.body).findByRole('dialog', {
      name: 'Personalizar legenda',
    })
    // It slides up as it opens: what follows measures it in its place.
    await Promise.all(dialog.getAnimations().map((slide) => slide.finished))
    const sheet = within(dialog)
    const picture = preview(dialog)
    await waitFor(() => expect(picture).toBeVisible())
    const medium = cueSize(picture)
    const slide = (name: string, value: string) =>
      fireEvent.change(sheet.getByRole('slider', { name }), {
        target: { value },
      })
    const cue = picture.querySelector('[data-cue]')!
    await slide('Tamanho', '75')
    // Told apart at a glance: a quarter smaller, and still readable.
    await expect(cueSize(picture)).toBeCloseTo(medium * 0.75, 0)
    await slide('Tamanho', '200')
    await slide('Altura da legenda', '80')
    // The largest line at the greatest height stays in the preview.
    await expect(cue.getBoundingClientRect().top).toBeGreaterThanOrEqual(
      picture.getBoundingClientRect().top,
    )
    const ink = () => getComputedStyle(cue).getPropertyValue('--cue-color')
    const cyan = sheet.getByRole<HTMLInputElement>('radio', { name: 'Ciano' })
    await userEvent.click(cyan)
    await expect(ink()).toBe(cyan.value)
    await fireEvent.input(sheet.getByLabelText('Cor do texto, Outra cor'), {
      // The outline's own black.
      target: { value: PADRAO.subtitleEdgeColor },
    })
    await expect(ink()).toBe(PADRAO.subtitleEdgeColor)
    await expect(
      sheet.getByText('Esta legenda pode sumir em cenas escuras.'),
    ).toBeVisible()
    const before = picture.getBoundingClientRect().top
    const last = sheet.getByRole('slider', { name: 'Opacidade do fundo' })
    last.scrollIntoView({ block: 'end' })
    await expect(picture.getBoundingClientRect().top).toBe(before)
    await expect(last.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      window.innerHeight,
    )
    await userEvent.click(
      sheet.getByRole('button', { name: 'Voltar ao Padrão' }),
    )
    await expect(picture).toHaveAccessibleName('Prévia da legenda: Padrão')
    await expect(cueSize(picture)).toBeCloseTo(medium, 0)
  },
}
