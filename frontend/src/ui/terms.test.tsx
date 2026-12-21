// The version `/termos` prints is the one the sign-up step (#2534) records:
// the page is read as a visitor reads it, and that number goes to the engine
// as `/aceite` sends it. Any other version is refused.
import { accountConsent, giveConsent, signIn } from '@filmes/engine'
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vite-plus/test'
import { useFixture } from '../../../packages/engine/test/fixture.ts'
import { Terms } from './terms'

/** The version `/termos` shows, read off the page. */
async function pageVersion() {
  const router = createRouter({
    routeTree: createRootRoute({ component: Terms }),
    history: createMemoryHistory({ initialEntries: ['/termos'] }),
  })
  await router.load()
  const page = renderToStaticMarkup(<RouterProvider router={router} />)
  return Number(
    /Versão (?:<!-- -->)?(\d+)(?:<!-- -->)?, em vigor desde/.exec(page)![1],
  )
}

it('records at /aceite the version /termos shows, and refuses any other', async () => {
  const version = await pageVersion()
  const fixture = useFixture()
  const signed = await fixture.ok(
    signIn({ sub: 'g-lia', email: 'lia@example.org', name: null }),
  )
  if (signed.kind !== 'account') throw new Error(`no account: ${signed.kind}`)

  expect(
    await fixture.run(
      giveConsent({
        account: signed.account,
        adult: true,
        terms: version + 1,
        visibility: 'public',
      }),
    ),
  ).toMatchObject({ output: { error: { reason: 'terms_required' } } })

  await fixture.ok(
    giveConsent({
      account: signed.account,
      adult: true,
      terms: version,
      visibility: 'public',
    }),
  )
  expect(await fixture.ok(accountConsent(signed.account))).toMatchObject({
    missing: [],
    terms: { version },
  })
})
