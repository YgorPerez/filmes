import {
  dismissPlayback,
  listCreate,
  pairTv,
  tvPosition,
  recommendSession,
} from '@filmes/engine'
import {
  brunoLovesHelena,
  engineRun,
  expect,
  loginAsBruno,
  test,
} from './support'

test('Bruno sees his playback progress across posters, even after he removes the title from Continuar assistindo', async ({
  page,
  isMobile,
  browser,
}) => {
  test.skip(Boolean(isMobile), 'The projects share Bruno’s positions')

  await brunoLovesHelena()
  await loginAsBruno(page)
  const owner = { owner: 'bruno' }
  const { deviceToken } = await engineRun((engine) =>
    engine.run(pairTv('casa-do-bruno'), owner),
  )
  const { session } = await engineRun((engine) =>
    engine.run(recommendSession({ attendees: ['dono'], count: 2 }), owner),
  )
  // As Horas Lentas is the first recommendation and runs for 104 minutes.
  const film = 'tt9000104'
  await engineRun((engine) =>
    engine.run(tvPosition(deviceToken, ['bruno'], film, 3120000, [0])),
  )
  const list = await engineRun((engine) =>
    engine.run(
      listCreate({
        title: 'Noites',
        ranked: true,
        visibility: 'public',
        items: [{ film }],
      }),
      owner,
    ),
  )
  const publicList = '/u/bruno/lista/' + list.id
  for (const url of [
    '/explorar?q=horas lentas',
    '/explorar?avaliar=1&q=horas lentas',
    '/listas/' + list.id,
    publicList,
    '/sessoes/' + session.id,
    '/sessoes',
  ]) {
    await page.goto(url)
    await expect(page.getByText('assistido 50%', { exact: true })).toHaveCount(
      1,
    )
  }
  // Hiding on Home preserves his progress on other screens.
  await engineRun((engine) =>
    engine.run(dismissPlayback(deviceToken, 'bruno', film)),
  )
  for (const url of [
    '/explorar?q=horas lentas',
    '/listas/' + list.id,
    '/sessoes/' + session.id,
    '/sessoes',
  ]) {
    await page.goto(url)
    await expect(page.locator('main')).toBeVisible()
    await expect(page.getByText('assistido 50%', { exact: true })).toHaveCount(
      1,
    )
  }
  const visitor = await browser.newPage()
  try {
    await visitor.goto(new URL(publicList, page.url()).href)
    await expect(visitor.getByRole('heading', { name: 'Noites' })).toBeVisible()
    await expect(visitor.getByText(/assistido \d+%/)).toHaveCount(0)
  } finally {
    await visitor.close()
  }
})
