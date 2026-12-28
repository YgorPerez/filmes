// @vitest-environment happy-dom
// Trakt turned off for all (#4193): no screen offers it, and the files she has still come in.
import { cleanup } from '@testing-library/react'
import { afterEach, expect, test } from 'vite-plus/test'
import { showScreen } from '../../test/show-screen'
import { GuestImport } from './guest-link'
import { PersonExportScreen } from './imports'
import { PersonImportsScreen } from './people'
import { IMPORTS } from './screens/imports.fixture'

afterEach(cleanup)

const OFF = { available: false, connected: false, off: true } as const

/** What would go to Trakt: the way to its page, and each form named after it
 * but the one of its ZIP. */
const offers = () =>
  [
    ...document.querySelectorAll('a[href="/servicos?servico=trakt"], form'),
  ].filter(
    (it) =>
      it.tagName === 'A' ||
      /^(?!.*ZIP).*Trakt/.test(it.getAttribute('aria-label') ?? ''),
  )

test.each([
  [
    'Levar daqui',
    '/meu-gosto/levar',
    (traktLink: object) => (
      <PersonExportScreen
        slug="bruno"
        page={{ ...IMPORTS, traktLink: { connected: false, ...traktLink } }}
      />
    ),
  ],
  [
    'Importar',
    '/meu-gosto/importar',
    (traktLink: object) => (
      <PersonImportsScreen
        slug="bruno"
        page={{
          ...IMPORTS,
          traktLink: { available: true, connected: false, ...traktLink },
        }}
      />
    ),
  ],
  [
    'a guest’s taste',
    '/participar/importar',
    (traktLink: object) => (
      <GuestImport
        guest
        action="/participar/importar/enviar"
        back="/participar"
        traktOff={'off' in traktLink}
      />
    ),
  ],
])('%s offers Trakt only while it is on', async (_, path, page) => {
  await showScreen(path, page({}))
  expect(offers()).not.toEqual([])
  cleanup()
  await showScreen(path, page(OFF))
  expect(offers()).toEqual([])
})
