// "Avisos neste aparelho" on Meu gosto (#582) over the build, on the
// fixture copy: with the notifications permission granted and a stubbed
// `pushManager`, the switch stores this browser's Inscrição de aviso for
// the logged-in Pessoa, and turning it off removes it. The server of the
// e2e has no VAPID key, so the page gets a stand-in one. Each project has
// its own Dono, on the same copy.

import { pushSubscriptions } from '@filmes/engine'
import { engineRun, expect, loginAs, section, snap, test } from './support'

/** A `pushManager` that subscribes without a push service. */
function stubPushManager(endpoint: string) {
  let subscribed = false
  const subscription = {
    endpoint,
    toJSON: () => ({
      endpoint,
      keys: { p256dh: 'BStubKey', auth: 'stubAuth' },
    }),
    unsubscribe: async () => {
      subscribed = false
      return true
    },
  }
  const pushManager = {
    getSubscription: async () => (subscribed ? subscription : null),
    subscribe: async () => {
      subscribed = true
      return subscription
    },
  }
  Object.defineProperty(ServiceWorkerRegistration.prototype, 'pushManager', {
    get: () => pushManager,
  })
}

test('the switch stores her browser’s subscription and takes it out', async ({
  page,
  context,
}, info) => {
  const [person, email] =
    info.project.name === 'desktop'
      ? ['bruno', 'bruno@example.org']
      : ['vera', 'vera@example.org']
  const endpoint = `https://push.example/${info.project.name}`
  await context.grantPermissions(['notifications'])
  await page.addInitScript(stubPushManager, endpoint)
  await page.route('**/avisos/chave', (route) =>
    route.fulfill({ json: { publicKey: 'BAEC' } }),
  )
  const stored = async () =>
    (await engineRun((engine) => engine.run(pushSubscriptions(person)))).map(
      (s) => s.endpoint,
    )

  await loginAs(page, email)
  await page.goto('/meu-gosto')
  const avisos = section(page, 'Avisos neste aparelho')
  const toggle = avisos.getByRole('switch', {
    name: 'Receber avisos neste aparelho',
  })
  await expect(toggle).toBeEnabled()
  await expect(toggle).toHaveAttribute('aria-checked', 'false')

  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-checked', 'true')
  await expect(avisos.getByText(/\(este aparelho\)$/u)).toBeVisible()
  expect(await stored()).toEqual([endpoint])
  await snap(page, info, 'avisos-ligado', avisos)

  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-checked', 'false')
  await expect(
    avisos.getByText('Nenhum aparelho recebe avisos ainda.'),
  ).toBeVisible()
  expect(await stored()).toEqual([])
})
