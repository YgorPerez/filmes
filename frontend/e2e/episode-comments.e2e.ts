import { comment } from '@filmes/engine'
import { browseSeason, reportWholeEpisode } from './playback-support'
import {
  addOwner,
  engineRun,
  expect,
  loginAs,
  loginAsBruno,
  reactHydrated,
  snap,
  test,
} from './support'

test('an unwatched episode keeps its conversation closed until requested @layout', async ({
  page,
  isMobile,
}, info) => {
  const email = `conversa-${info.project.name}@example.org`
  await addOwner(`Conversa ${info.project.name}`, email)
  await loginAs(page, email)
  await page.goto(isMobile ? '/serie/tt9050702' : '/serie/tt9050703')
  const season = page.getByRole('list', { name: 'Temporada 1' })
  await expect(season).toBeVisible()
  await snap(page, info, 'list', season)
  await season.getByRole('button', { name: 'Comentários de T1E1' }).click()
  const thread = page.getByRole('dialog')
  await expect(thread.getByText('0 comentários')).toBeVisible()
  await expect(thread.getByRole('textbox')).toHaveCount(0)
  await snap(page, info, 'closed', thread)
  await thread.getByRole('button', { name: 'Mostrar mesmo assim' }).click()
  await thread.getByRole('textbox').fill('O trem volta!')
  const spoiler = thread.getByRole('checkbox', { name: 'Tem spoiler' })
  await expect(spoiler).toBeVisible()
  await spoiler.check()
  await thread.getByRole('button', { name: 'Comentar', exact: true }).click()
  await expect(thread.getByText('1 comentário', { exact: true })).toBeVisible()
  await expect(thread.getByText('O trem volta!')).toBeHidden()
  await snap(page, info, 'spoiler', thread)
  await thread.getByText('Mostrar spoiler').click()
  await expect(thread.getByText('O trem volta!')).toBeVisible()
  await page.keyboard.press('Escape')
  await season.getByRole('button', { name: 'Comentários de T1E1' }).click()
  await expect(thread.getByText('1 comentário', { exact: true })).toBeVisible()
  await expect(thread.getByText('O trem volta!')).toHaveCount(0)
  await thread.getByRole('button', { name: 'Mostrar mesmo assim' }).click()
  const edit = thread.getByRole('button', { name: /Editar o comentário/ })
  await expect(edit).toBeVisible()
  await edit.click()
  const editor = thread.getByRole('form', { name: 'Editar comentário' })
  await editor.getByRole('textbox').fill('Adorei!')
  await editor.getByRole('checkbox', { name: 'Tem spoiler' }).uncheck()
  await editor.getByRole('button', { name: 'Salvar' }).click()
  await expect(thread.getByText('Adorei!')).toBeVisible()
  await thread.getByText('Apagar', { exact: true }).click()
  await thread.getByRole('button', { name: 'Apagar comentário' }).click()
  await expect(thread.getByText('Nenhum comentário ainda.')).toBeVisible()
})

test('the end of an episode opens its conversation', async ({
  page,
  isMobile,
}, info) => {
  test.skip(isMobile, 'The projects share Bruno’s playback preferences')
  await reportWholeEpisode(page)
  await loginAsBruno(page)
  await page.goto('/reproducao')
  await page
    .getByRole('checkbox', {
      name: 'Reproduzir o próximo episódio automaticamente',
    })
    .uncheck()
  await expect(page.getByText('Preferências salvas.')).toBeVisible()
  await page.goto('/serie/tt9050703')
  await browseSeason(page, 1)
  const start = page.getByRole('button', { name: 'Reproduzir T1E2' })
  await reactHydrated(start)
  await start.click()
  await page
    .getByLabel('Reprodução de T1E2')
    .evaluate(async (v: HTMLVideoElement) => {
      await v.play()
      v.currentTime = v.duration
    })
  await expect(
    page.getByRole('button', { name: 'Reproduzir agora T2E1' }),
  ).toBeVisible()
  await snap(
    page,
    info,
    'player',
    page.getByRole('list', { name: 'Temporada 1' }).locator('../..'),
  )
  await page.getByRole('button', { name: 'Comentar T1E2' }).click()
  await expect(page.getByRole('dialog').getByRole('textbox')).toBeVisible()
})

test('another viewer hearts and reports a comment in the episode sheet', async ({
  page,
  isMobile,
}, info) => {
  test.skip(isMobile, 'The projects share the same episode and report')
  await loginAs(page, 'vera@example.org')
  await engineRun((engine) =>
    engine.run(
      comment({ target: 'episode:tt9050701.1.1', text: 'Que chegada!' }),
      { owner: 'vera' },
    ),
  )
  await page.context().clearCookies()
  await loginAsBruno(page)
  await page.goto('/serie/tt9050701')
  await page.getByRole('button', { name: 'Comentários de T1E1' }).click()
  const thread = page.getByRole('dialog', { name: 'Comentários de T1E1' })
  await expect(thread.getByText('1 comentário', { exact: true })).toBeVisible()
  await thread.getByRole('button', { name: 'Mostrar mesmo assim' }).click()
  await expect(thread.getByText('Que chegada!')).toBeVisible()
  const like = thread.getByRole('button', { name: /^Curtir/ })
  await expect(like).toBeVisible()
  await like.click()
  await expect(thread.getByRole('button', { name: /^Curtiu/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await snap(page, info, 'liked', thread)
  await thread.getByRole('button', { name: 'Denunciar' }).click()
  const report = page.getByRole('dialog', { name: /Denunciar o comentário/ })
  await report.getByLabel('Spam').check()
  await report.getByRole('button', { name: 'Enviar denúncia' }).click()
  await expect(thread.getByText(/Denúncia enviada/)).toBeVisible()
})

test('a conversation continues past its first page', async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, 'The projects share this conversation')
  await addOwner('Rita', 'rita@example.org')
  await loginAs(page, 'rita@example.org')
  await page.context().clearCookies()
  await loginAsBruno(page)
  await page.context().clearCookies()
  await loginAs(page, 'vera@example.org')
  await engineRun(async (engine) => {
    const write = (n: number) =>
      engine.run(
        comment({ target: 'episode:tt9050701.1.2', text: `Comentário ${n}` }),
        { owner: ['bruno', 'vera', 'rita'][n % 3]! },
      )
    for (let n = 1; n <= 50; n++) {
      const result = await write(n)
      if (result.exitCode !== 0) return result
    }
    return write(51)
  })
  await page.goto('/serie/tt9050701')
  await page.getByRole('button', { name: 'Comentários de T1E2' }).click()
  const thread = page.getByRole('dialog')
  await expect(thread.getByText('51 comentários')).toBeVisible()
  await thread.getByRole('button', { name: 'Mostrar mesmo assim' }).click()
  const next = thread.getByRole('button', { name: 'Mais comentários' })
  await expect(next).toBeVisible()
  await next.click()
  await expect(thread.getByText('Comentário 51', { exact: true })).toBeVisible()
})
