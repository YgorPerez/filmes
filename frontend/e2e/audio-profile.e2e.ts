import type { Page } from '@playwright/test'
// Finder TV's per-Pessoa audio and subtitle preferences (#1811): edit in
// Meu gosto, save through the page, and read the same profile from engine.

import {
  setHouseholdLogin,
  audioProfile,
  type PlaybackProfile,
} from '@filmes/engine'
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

test('a keeper protects a profile and switching viewers locks it again', async ({
  page,
  context,
}, info) => {
  test.setTimeout(90000)
  await loginAsBruno(page)
  const settings = '/meu-gosto/audio?pessoa=iara'
  await page.goto(settings)
  await page.getByLabel('Novo PIN').fill('0482')
  await page.getByRole('button', { name: 'Salvar PIN' }).click()
  await expect(page.getByText('PIN atualizado.')).toBeVisible()
  await snap(page, info, 'settings')
  await expect(page.getByLabel('Novo PIN')).toHaveValue('')
  await page.goto('/meu-gosto/audio')
  await page.getByLabel('Novo PIN').fill('1357')
  await page.getByRole('button', { name: 'Salvar PIN' }).click()
  await expect(page.getByText('PIN atualizado.')).toBeVisible()
  const password = 'senha da sala compartilhada'
  await engineRun((engine) =>
    engine.run(setHouseholdLogin('casa-do-bruno', 'sala-pin', password), {
      owner: 'bruno',
    }),
  )
  await context.clearCookies()
  await page.goto('/perfis')
  await page.getByLabel('Identificador da Casa').fill('sala-pin')
  await page.getByLabel('Senha da Casa').fill(password)
  await page.getByRole('button', { name: 'Entrar na Casa' }).click()
  await expect(page.getByRole('link', { name: /Iara.*PIN/ })).toBeVisible()
  await snap(page, info, 'profiles-pin')
  await page.goto('/perfis?pessoa=iara')
  await expect(page.getByText('Prateleiras de Iara')).toHaveCount(0)
  const submit = async (pin: string) => {
    await page.getByLabel('PIN de Iara').fill(pin)
    await page.getByRole('button', { name: 'Desbloquear' }).click()
  }
  await submit('0000')
  await expect(page.getByRole('alert')).toContainText('Confira o PIN')
  await snap(page, info, 'unlock')
  await submit('0482')
  await expect(page.getByText('Prateleiras de Iara')).toBeVisible()
  await page.getByRole('link', { name: 'Explorar' }).click()
  await expect(page.getByLabel('Buscar um título')).toBeVisible()
  await page.getByRole('link', { name: 'Voltar às Prateleiras' }).click()
  await page.getByRole('link', { name: 'Trocar quem vai assistir' }).click()
  await checkGroupUnlock(page, submit)
  const denied = await page.request.post('/api/casa/pin', {
    headers: { origin: new URL(page.url()).origin },
    form: { pessoa: 'iara', remover: 'sim' },
  })
  expect(denied.status()).toBe(403)
  await context.clearCookies()
  await loginAsBruno(page)
  await page.goto(settings)
  await page.getByRole('button', { name: 'Remover PIN' }).click()
  await expect(page.getByText('PIN removido.')).toBeVisible()
})

async function checkGroupUnlock(
  page: Page,
  submit: (pin: string) => Promise<void>,
) {
  const selection = '/perfis?pessoa=bruno,iara'
  await page.goto(selection)
  await page.getByLabel('PIN de Bruno').fill('1357')
  await page.getByRole('button', { name: 'Desbloquear' }).click()
  await expect(page.getByLabel('PIN de Iara')).toBeVisible()
  await expect(page.getByText('Para o grupo')).toHaveCount(0)
  await page.goto(selection + '&explorar=todos')
  await expect(page.getByLabel('PIN de Iara')).toBeVisible()
  await expect(page.getByLabel('Buscar um título')).toHaveCount(0)
  await submit('0482')
  await expect(page.getByLabel('Buscar um título')).toBeVisible()
  await page.getByRole('link', { name: 'Voltar às Prateleiras' }).click()
  await expect(page.getByText('Sugestões para Bruno e Iara')).toBeVisible()
  const group = '/perfis?pessoa=teo&explorar=grupo%3Diara'
  await page.goto(group)
  await expect(
    page.getByRole('button', { name: 'Aplicar filtros' }),
  ).toHaveCount(0)
  await submit('0482')
  await expect(
    page.getByRole('button', { name: 'Assistir com · Iara' }),
  ).toBeVisible()
  await page.goto('/perfis')
  await page.goto(group)
  await expect(page.getByLabel('PIN de Iara')).toBeVisible()
  await page.goto('/perfis?pessoa=iara')
  await expect(page.getByLabel('PIN de Iara')).toBeVisible()
}
