import { updateAnimeMap } from '@filmes/engine'
import { engineRun, expect, loginAsBruno, snap, test } from './support'

test('Sobre links out to AnimeThemes and offers a song only with a music service', async ({
  page,
}, info) => {
  await engineRun((engine) => engine.run(updateAnimeMap), {
    FILMES_GRAVACOES: '../tests/fixture/gravacoes',
  })
  await loginAsBruno(page)
  await page.goto('/serie/tt9050701')
  await page.getByRole('tab', { name: 'Sobre' }).click()
  await snap(page, info, 'after')
  const section = page.getByRole('region', {
    name: 'Aberturas e encerramentos',
  })
  await expect(section).toContainText('DREAM SOLISTER')
  await expect(section).toContainText('Kitauji Quartet')
  await expect(section.getByRole('link', { name: /Ouvir/ })).toHaveCount(2)
  await expect(
    section.getByRole('link', { name: /Ouvir/ }).first(),
  ).toHaveAttribute(
    'href',
    'https://open.spotify.com/track/59Swm876fBPn9qGsRByJNV',
  )
  await expect(
    section.getByRole('link', { name: /AnimeThemes/ }).first(),
  ).toHaveAttribute(
    'href',
    'https://animethemes.moe/anime/hibike_euphonium/OP1-NCBD1080',
  )
  await expect(section.locator('iframe,video,audio')).toHaveCount(0)
  await snap(page, info, 'themes', section)
})
