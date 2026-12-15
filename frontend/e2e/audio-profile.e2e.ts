// Finder TV's per-Pessoa audio and subtitle preferences (#1811): edit in
// Meu gosto, save through the page, and read the same profile from engine.

import { audioProfile, type PlaybackProfile } from '@filmes/engine'
import { expect, loginAsBruno, snap, test, engineRun } from './support'

test('Bruno saves his Finder TV audio and subtitle preferences', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'one project writes this fixture')
  await loginAsBruno(page)
  await page.goto('/meu-gosto')
  await page.getByRole('link', { name: 'Áudio e legendas' }).click()
  await expect(
    page.getByRole('heading', { level: 1, name: 'Áudio e legendas' }),
  ).toBeVisible()

  await page
    .getByRole('combobox', { name: 'Idioma de áudio preferido' })
    .selectOption('ja')
  await page
    .getByRole('combobox', { name: 'Idioma de áudio alternativo' })
    .selectOption('pt-BR')
  await page
    .getByRole('combobox', { name: 'Idioma das legendas' })
    .selectOption('es')
  await page
    .getByRole('checkbox', {
      name: 'Só mostrar legendas quando o áudio não estiver no meu idioma',
    })
    .uncheck()
  await page
    .getByRole('combobox', { name: 'Tamanho da legenda' })
    .selectOption('large')
  await page
    .getByRole('combobox', { name: 'Cor da legenda' })
    .selectOption('yellow')
  await page.getByRole('button', { name: 'Salvar preferências' }).click()
  await expect(page).toHaveURL(/feito=salvo/u)
  await expect(page.getByText('Preferências salvas.')).toBeVisible()
  await expect(
    page.getByRole('combobox', { name: 'Idioma de áudio preferido' }),
  ).toHaveValue('ja')
  await snap(page, info, 'audio-profile')

  const saved = await engineRun((engine) =>
    engine.run(audioProfile({ person: 'bruno' }), { owner: 'bruno' }),
  )
  const profile: PlaybackProfile = {
    preferredAudioLanguage: 'ja',
    fallbackAudioLanguage: 'pt-BR',
    subtitleLanguage: 'es',
    subtitlesOnlyWhenAudioDiffers: false,
    subtitleSize: 'large',
    subtitleStyle: 'yellow',
  }
  expect(saved.profile).toEqual(profile)
})
