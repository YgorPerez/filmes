// The Perfil (#594, map #459): a Dona of each project (they share the
// copy) logs in, so her Conta makes her Perfil, and marks two watches
// through the engine, one public and one "só eu". A visitor with no login
// opens `/u/<handle>`: her name and the public watch, never the "só eu"
// one nor her e-mail, "Entrar" in the bar and none of the Dono's
// tabs, and `noindex`. She closes her Perfil on Meu gosto: the visitor's
// page is the 404; "Ver meu Perfil" still opens it for her. She opens it
// again.

import {
  addOwner,
  expect,
  loginAs,
  notice,
  snap,
  test,
  writeWatch,
} from './support'

/** The Dona of the project: her name, slug and e-mail. */
const donaOf = (project: string) =>
  project === 'desktop'
    ? { name: 'Nina', slug: 'nina', email: 'nina@example.org' }
    : { name: 'Olga', slug: 'olga', email: 'olga@example.org' }

/** Her two watches, once: a retry finds them there. */
async function writeDiary(slug: string) {
  for (const [film, onlyMe, text] of [
    ['tt9000101', false, 'O farol no fim, e a areia.'],
    ['tt9000102', true, 'Só para mim: dormi no meio.'],
  ] as const)
    await writeWatch(slug, { film, rating: 8, private: onlyMe, text })
}

test('a visitor reads a public Perfil, and its Dona closes it', async ({
  page,
  browser,
}, info) => {
  const dona = donaOf(info.project.name)
  await addOwner(dona.name, dona.email)
  await loginAs(page, dona.email)
  await writeDiary(dona.slug)

  const visitor = await browser.newContext({
    viewport: page.viewportSize(),
    isMobile: info.project.name === 'mobile',
  })
  const anonymous = await visitor.newPage()
  try {
    const response = await anonymous.goto(`/u/${dona.slug}`)
    expect(response?.status()).toBe(200)
    expect(response?.headers()['x-robots-tag']).toBe('noindex')
    await expect(
      anonymous.getByRole('heading', { level: 1, name: dona.name }),
    ).toBeVisible()
    // The public watch is a poster of the Diário; what she wrote is on its page.
    await anonymous.getByRole('link', { name: /^O Farol de Areia/ }).click()
    await expect(anonymous).toHaveURL(/\/u\/[^/]+\/historico\/[^/]+$/)
    await expect(
      anonymous.getByText('O farol no fim, e a areia.'),
    ).toBeVisible()
    await anonymous.goBack()
    await expect(
      anonymous.getByRole('heading', { level: 1, name: dona.name }),
    ).toBeVisible()
    // One poster, the public one: nothing of what she kept to herself.
    await expect(
      anonymous.getByRole('region', { name: 'Diário' }).getByRole('listitem'),
    ).toHaveCount(1)
    await expect(anonymous.getByText(/dormi no meio/)).toHaveCount(0)
    await expect(anonymous.getByRole('link', { name: 'Entrar' })).toBeVisible()
    await expect(
      anonymous.getByRole('navigation', { name: 'Principal' }),
    ).toHaveCount(0)
    const html = await anonymous.content()
    expect(html).not.toContain(dona.email)
    expect(html).toContain('<meta name="robots" content="noindex"')
    await snap(anonymous, info, 'profile-public')

    // Her number of films and "Ver tudo" open the whole Diário, by month.
    await expect(
      anonymous.getByRole('link', { name: '1 filme' }),
    ).toHaveAttribute('href', `/u/${dona.slug}/historico/tudo`)
    await anonymous.getByRole('link', { name: 'Ver tudo do Diário' }).click()
    await expect(
      anonymous.getByRole('heading', {
        level: 1,
        name: `Diário de ${dona.name}`,
      }),
    ).toBeVisible()
    await expect(
      anonymous.getByRole('link', { name: /^O Farol de Areia/ }),
    ).toBeVisible()
    await expect(anonymous.getByRole('main')).not.toContainText('dormi')
    await expect(anonymous.getByRole('main').getByRole('listitem')).toHaveCount(
      1,
    )

    // She closes it on Meu gosto.
    await page.goto('/meu-gosto/conta')
    const toggle = page.getByRole('switch', { name: 'Perfil público' })
    await expect(toggle).toBeChecked()
    await snap(
      page,
      info,
      'profile-switch-open',
      page.getByRole('region', { name: 'Perfil público' }),
    )
    await toggle.click()
    // Meu gosto has the push card's status too (#582).
    await expect(
      notice(page).filter({ hasText: 'Seu Perfil está fechado' }),
    ).toBeVisible()
    // It stays on the Conta tab (#1041).
    await expect(page).toHaveURL(/\/meu-gosto\/conta\?perfil=fechado#perfil$/)
    await expect(
      page.getByRole('switch', { name: 'Perfil público' }),
    ).not.toBeChecked()
    await snap(
      page,
      info,
      'profile-switch-closed',
      page.getByRole('region', { name: 'Perfil público' }),
    )

    const closed = await anonymous.goto(`/u/${dona.slug}`)
    expect(closed?.status()).toBe(404)
    await expect(
      anonymous.getByRole('heading', {
        level: 1,
        name: 'Não achamos esta página',
      }),
    ).toBeVisible()
    await snap(anonymous, info, 'profile-closed-404')

    // She still sees hers, with the note that only she does.
    await page.getByRole('link', { name: 'Ver meu Perfil' }).click()
    await expect(page).toHaveURL(new RegExp(`/u/${dona.slug}$`))
    await expect(page.getByText(/só você vê esta página/)).toBeVisible()
    await expect(page.getByRole('link', { name: /, só você$/ })).toBeVisible()
    await snap(page, info, 'profile-own-closed')
  } finally {
    await visitor.close()
    // Opened again, as a retry expects to find it.
    await page.goto('/meu-gosto/conta')
    const toggle = page.getByRole('switch', { name: 'Perfil público' })
    if ((await toggle.getAttribute('aria-checked')) === 'false') {
      await toggle.click()
      await expect(page).toHaveURL(/perfil=aberto/)
    }
    await expect(
      page.getByRole('switch', { name: 'Perfil público' }),
    ).toBeChecked()
  }
})

test('an unknown handle and a Pessoa without a Conta are the 404', async ({
  page,
}) => {
  for (const handle of ['ninguem', 'iara']) {
    const response = await page.goto(`/u/${handle}`)
    expect(response?.status()).toBe(404)
    await expect(
      page.getByRole('link', { name: 'Entrar' }).first(),
    ).toBeVisible()
  }
})

test('she picks and orders her Favoritos on her own Perfil', async ({
  page,
  browser,
}, info) => {
  const slug = info.project.name === 'desktop' ? 'tarsila' : 'anita'
  await addOwner(slug, `${slug}@example.org`)
  await loginAs(page, `${slug}@example.org`)
  await page.goto(`/u/${slug}`)

  await page.getByRole('button', { name: /^Escolher seus Favoritos/ }).click()
  const sheet = page.getByRole('dialog', { name: 'Favoritos' })
  for (const film of ['O Farol de Areia', 'Pequenos Milagres']) {
    await sheet.getByRole('combobox', { name: 'Filme' }).fill(film)
    await sheet.getByRole('option', { name: film }).first().click()
    await sheet.getByRole('button', { name: 'Pôr nos Favoritos' }).click()
    // The sheet stays, with the film in the list.
    await expect(
      sheet.getByRole('listitem').filter({ hasText: film }),
    ).toBeVisible()
  }
  await sheet.getByRole('button', { name: 'Subir Pequenos Milagres' }).click()
  await expect(sheet.getByRole('listitem').first()).toContainText('Milagres')
  await snap(page, info, 'profile-favorites-editor')
  await page.keyboard.press('Escape')

  const visitor = await browser.newContext()
  try {
    const anonymous = await visitor.newPage()
    for (const reader of [page, anonymous]) {
      if (reader === anonymous) await reader.goto(`/u/${slug}`)
      const films = reader
        .getByRole('region', { name: 'Favoritos' })
        .getByRole('listitem')
      await expect(films).toHaveText([/Milagres/, /Farol/])
    }
    await expect(
      anonymous.getByRole('button', { name: 'Editar Favoritos' }),
    ).toHaveCount(0)
  } finally {
    await visitor.close()
  }

  // Her whole Diário is the one she edits.
  await page.goto(`/u/${slug}/historico/tudo`)
  await expect(page).toHaveURL(/\/diario$/)
})
