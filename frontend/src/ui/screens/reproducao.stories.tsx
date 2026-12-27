import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, waitFor, within } from 'storybook/test'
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
    const choose = (name: string) =>
      userEvent.click(sheet.getByRole('radio', { name }))
    await choose('Muito pequena')
    // Told apart at a glance: a quarter smaller, and still readable.
    await expect(cueSize(picture)).toBeCloseTo(medium * 0.75, 0)
    await choose('Muito grande')
    await expect(cueSize(picture)).toBeGreaterThanOrEqual(27)
    await choose('Amarela')
    await expect(picture.querySelector('[data-cue]')).toHaveAttribute(
      'data-color',
      'yellow',
    )
    const before = picture.getBoundingClientRect().top
    const last = sheet.getByRole('radio', { name: 'No alto' })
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
