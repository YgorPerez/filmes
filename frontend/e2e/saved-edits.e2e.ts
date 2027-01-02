// The queue of offline edits in the browser's own database (#3491): what she edited is there after the browser is
// killed, what an earlier version left in localStorage moves without going twice, and a browser that refuses the
// database keeps the edits in localStorage. Sair with Notas not saved (#3490) is here too. The queue on a page is `film-page.e2e.ts`'s and `gallery.e2e.ts`'s; signing
// out, `pwa.e2e.ts`'s.

import { chromium, type BrowserContext, type Page } from '@playwright/test'
import {
  addOwner,
  expect,
  loginAs,
  reactHydrated,
  offlineEdits,
  test,
  youTab,
} from './support'

const FILM = '/filme/tt9000403'
const RATED = /Sua nota: 4 de 5 estrelas/
const pending = (page: Page) =>
  page.getByRole('complementary', { name: 'Alterações pendentes' })

/** Rates `FILM` with no connection, until the page says that it was kept. */
async function rateOffline(page: Page) {
  const star = page.getByRole('button', {
    name: '4 de 5 estrelas',
    exact: true,
  })
  await page.goto(FILM)
  await reactHydrated(star)
  await page.context().setOffline(true)
  await star.click()
  await expect(
    pending(page).getByRole('button', { name: 'Enviar alteração' }),
  ).toBeVisible()
}

/** The requests of any tab that send her edit. */
function sends(context: BrowserContext) {
  const sent: string[] = []
  context.on('request', (request) => {
    const body = request.method() === 'POST' && request.postData()
    if (
      body &&
      request.url().includes('/_serverFn/') &&
      ['tt9000403', 'version', 'nota'].every((word) => body.includes(word))
    )
      sent.push(request.url())
  })
  return sent
}

const oldPlace = (page: Page) =>
  page.evaluate(() =>
    Object.keys(localStorage).filter((key) => key.startsWith('finder.edits')),
  )

test('an edit made offline survives the browser killed at once, and goes when the connection returns', async ({
  baseURL,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'one writer')
  await addOwner('Olga', 'olga-edits@example.org')
  // A profile on the disk, as hers is; Playwright's own contexts have none.
  const open = () =>
    chromium.launchPersistentContext(info.outputPath('profile'), {
      baseURL,
      channel: 'chrome',
      headless: true,
      args: info.project.use.launchOptions?.args,
    })
  const first = await open()
  const page = await first.newPage()
  await loginAs(page, 'olga-edits@example.org')
  const cookies = await first.cookies()
  await rateOffline(page)
  const killed = first.waitForEvent('close')
  const devtools = await first.browser()!.newBrowserCDPSession()
  // The process dies with no goodbye, so it never answers either.
  void devtools.send('Browser.crash').catch(() => undefined)
  await killed

  const second = await open()
  try {
    // Hers was on the disk long before; this login is seconds old.
    await second.addCookies(cookies)
    const sent = sends(second)
    const again = await second.newPage()
    await again.goto(FILM)
    await expect.poll(() => offlineEdits(again)).toEqual([])
    await again.reload()
    await expect(again.getByText(RATED)).toBeVisible()
    await expect(pending(again)).toHaveCount(0)
    expect(sent).toHaveLength(1)
  } finally {
    await second.close()
  }
})

test('an edit that an earlier version left moves, and two tabs opening at once send it once', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'one writer')
  await addOwner('Tereza', 'tereza-edits@example.org')
  await loginAs(page, 'tereza-edits@example.org')
  await rateOffline(page)
  const [edit] = await offlineEdits(page, [])
  /** As the version before kept it. */
  const inOldPlace = () =>
    page.evaluate(
      (row) =>
        localStorage.setItem(`finder.edits.v1.${row.id}`, JSON.stringify(row)),
      edit!,
    )
  await inOldPlace()
  await page.goto('about:blank')

  const sent = sends(context)
  await context.setOffline(false)
  const other = await context.newPage()
  await Promise.all([page.goto(FILM), other.goto(FILM)])
  await expect.poll(() => oldPlace(page)).toEqual([])
  await expect.poll(() => offlineEdits(page)).toEqual([])
  // A browser killed now may bring back what localStorage had let go.
  await inOldPlace()
  for (const tab of [page, other]) {
    await tab.reload()
    await expect(tab.getByText(RATED)).toBeVisible()
    await expect(pending(tab)).toHaveCount(0)
  }
  await expect.poll(() => oldPlace(page)).toEqual([])
  expect(sent).toHaveLength(1)
})

test('a browser that refuses the database keeps the edit in the old place, and the report says only why', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'one writer')
  await page.addInitScript(() => {
    IDBFactory.prototype.open = () => {
      throw new DOMException('refused on /filme/tt9000403', 'SecurityError')
    }
  })
  const reported = page.waitForRequest(
    (request) =>
      request.url().endsWith('/api/falhas') &&
      request.method() === 'POST' &&
      !!request.postData()?.includes('edits_'),
  )
  await addOwner('Zilda', 'zilda-edits@example.org')
  await loginAs(page, 'zilda-edits@example.org')
  await rateOffline(page)
  expect(await oldPlace(page)).toHaveLength(1)
  await page.context().setOffline(false)
  await expect(page.getByText('Alterações sincronizadas.')).toBeVisible()
  expect(await oldPlace(page)).toEqual([])
  await page.reload()
  await expect(page.getByText(RATED)).toBeVisible()

  // The first page only announces the reports: they leave from the next on.
  const { report } = (await reported).postDataJSON() as {
    report: Record<string, unknown>
  }
  expect(report).toMatchObject({
    operation: 'page',
    code: 'edits_security_error',
  })
  expect(JSON.stringify(report)).not.toContain('refused on')

  // What the database may still have is unknown, and Sair says so.
  const you = await youTab(page)
  await you.getByRole('button', { name: 'Sair', exact: true }).click()
  await expect(pending(page)).toContainText('Pode haver uma alteração sua')
  await pending(page).getByRole('button', { name: 'Sair assim mesmo' }).click()
  await expect(page).toHaveURL(/\/entrar$/)
})

test('a transaction that the browser aborts is done again, and is no failure', async ({
  page,
}, info) => {
  // Each project has its own writer.
  const email = `davi-${info.project.name}@example.org`
  await addOwner(`Davi ${info.project.name}`, email)
  await loginAs(page, email)
  const reports: string[] = []
  page.on('request', (request) => {
    if (request.url().endsWith('/api/falhas') && request.method() === 'POST')
      reports.push(request.postData() ?? '')
  })
  // The browser's own abort, once for a reading and once for a write.
  await page.addInitScript(() => {
    const aborted: string[] = []
    Object.assign(window, { aborted })
    const transaction = Reflect.get(IDBDatabase.prototype, 'transaction') as (
      this: IDBDatabase,
      ...asked: unknown[]
    ) => IDBTransaction
    IDBDatabase.prototype.transaction = function (...asked) {
      const tx = transaction.apply(this, asked)
      if (this.name === 'finder-edits' && !aborted.includes(tx.mode)) {
        aborted.push(tx.mode)
        queueMicrotask(() => tx.abort())
      }
      return tx
    }
  })
  await rateOffline(page)
  expect(
    await page.evaluate(
      () => (window as unknown as { aborted: string[] }).aborted,
    ),
  ).toEqual(['readonly', 'readwrite'])
  // The database has the edit, and not the place for when it is refused.
  expect.soft(await oldPlace(page)).toEqual([])

  await page.context().setOffline(false)
  await expect(page.getByText('Alterações sincronizadas.')).toBeVisible()
  // The reports leave in order: once this one did, any before it did too.
  await page.evaluate(() => {
    const error = new RangeError('last')
    error.stack = `RangeError: last\n    at f (${location.origin}/assets/last.js:1:1)`
    dispatchEvent(new ErrorEvent('error', { error }))
  })
  await expect.poll(() => reports.join()).toContain('"range_error"')
  expect(reports.filter((body) => body.includes('"edits_'))).toEqual([])
  await page.reload()
  await expect(page.getByText(RATED)).toBeVisible()
})

test('Sair asks about the Notas not saved, and leaves none behind', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'one writer')
  await addOwner('Vilma', 'vilma-edits@example.org')
  await loginAs(page, 'vilma-edits@example.org')
  const drafts = () =>
    page.evaluate(() =>
      Object.keys(localStorage).filter((key) => key.startsWith('filmes-notas')),
    )
  await page.evaluate(() =>
    localStorage.setItem(
      'filmes-notas:vilma',
      JSON.stringify({
        ratings: { tt9000403: { title: 'Um filme', year: 2001, rating: 8 } },
      }),
    ),
  )
  const you = await youTab(page)
  const leave = you.getByRole('button', { name: 'Sair', exact: true })
  await leave.click()
  await expect(pending(page)).toContainText('1 nota sua ainda não foi salva.')
  await pending(page).getByRole('button', { name: 'Cancelar' }).click()
  expect(await drafts()).toHaveLength(1)
  await leave.click()
  page.once('dialog', (dialog) => dialog.accept())
  await pending(page).getByRole('button', { name: 'Descartar e sair' }).click()
  await expect(page).toHaveURL(/\/entrar$/)
  expect(await drafts()).toEqual([])
})
