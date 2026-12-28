import { recommendSession, nominateFilm } from '@filmes/engine'
import {
  engineRun,
  expect,
  loginAsBruno,
  openFilmRow,
  snap,
  test,
} from './support'

test(
  'open only the confirmed film in Cinemas without losing a Cartaz mark',
  { tag: '@layout' },
  async ({ page }, info) => {
    const attendees = ['bruno', 'iara']
    const opened = await engineRun((engine) =>
      engine.run(recommendSession({ attendees, count: 4 }), { owner: 'bruno' }),
    )
    const session = opened.session.id
    for (const [person, film] of [
      ['bruno', 'tt9000104'],
      ['iara', 'tt9012601'],
    ] as const) {
      if (opened.films.some((item) => item.id === film)) continue
      await engineRun((engine) =>
        engine.run(nominateFilm({ session, person, film }), { owner: 'bruno' }),
      )
    }
    await loginAsBruno(page)
    await page.goto('/sessoes/' + session)
    const rows = page.getByRole('article')
    const row = await openFilmRow(rows.filter({ hasText: 'As Horas Lentas' }))
    const swap = row.getByRole('button', { name: 'Trocar' })
    await swap.click()
    const shortcut = row.getByRole('link', {
      name: /Horários de As Horas Lentas/,
    })
    await expect(shortcut).toBeVisible()
    await snap(page, info, 'cartaz')
    const popup = page.waitForEvent('popup')
    await shortcut.click()
    const cinemas = await popup
    await expect(
      cinemas.getByRole('heading', { name: 'As Horas Lentas', level: 1 }),
    ).toBeVisible()
    await expect(cinemas).toHaveURL(/tt9000104#no-cinema$/)
    const panel = cinemas.getByRole('tabpanel', { name: 'No cinema' })
    await expect(panel.getByRole('article')).toHaveCount(1)
    await expect(cinemas.getByRole('link', { name: /13:10/ })).toHaveAttribute(
      'href',
      'https://checkout.ingresso.com/?sessionId=108&partnership=home',
    )
    await expect(panel.getByRole('button', { name: 'Em cartaz' })).toHaveCount(
      0,
    )
    await expect(cinemas.locator('#intro')).toBeHidden()
    await snap(cinemas, info, 'horarios')
    await cinemas.close()
    await expect(swap).toHaveAttribute('aria-pressed', 'true')

    // Only one of the two Reprise films is on this Cartaz.
    const remake = await openFilmRow(rows.filter({ hasText: 'Reprise' }))
    await expect(remake.getByRole('link', { name: /Horários de/ })).toHaveCount(
      0,
    )
    const absent = await openFilmRow(
      rows.filter({ hasNotText: /As Horas Lentas|Reprise/ }).first(),
    )
    await expect(absent.getByRole('link', { name: /Horários de/ })).toHaveCount(
      0,
    )
  },
)
