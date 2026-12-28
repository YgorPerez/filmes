import { afterEach, expect, test, vi } from 'vite-plus/test'
import { whyNot, readMessages } from './words'

afterEach(() => vi.unstubAllGlobals())

/** What the server, the network and the page call a title that did not play. */
const CODES = [
  'no_source',
  'preparing',
  'provider_unavailable',
  'addon_unavailable',
  'addon_throttled',
  'provider_denied',
  'invalid_key',
  'file_restricted',
  'age_rating',
  'unauthorized',
  'locked',
  'playback_off',
  'playback_terms',
  'busy',
  'unavailable',
  'gateway_error',
  'network_timeout',
  'network_offline',
  'network_error',
  'invalid_request',
  'forbidden',
  'not_found',
  'http_error',
  'app_error',
  'torrent_only',
  'no_conversion',
  'conversion',
  'unknown',
  'place',
  // One from a server newer than the page.
  'something_new',
]

test('every reason has its words on a browser from before `Object.hasOwn`', () => {
  const old = Object.create(Object) as ObjectConstructor
  Object.defineProperty(old, 'hasOwn', { value: undefined })
  vi.stubGlobal('Object', old)
  for (const error of CODES)
    for (const episode of [false, true])
      for (const tried of [0, 3]) {
        const said = whyNot({ error, tried }, readMessages, { episode })
        expect(`${error}: ${said}`).toMatch(
          new RegExp(`^${error}: [A-ZÀ-Ú].{20,}\\.$`),
        )
      }
})

test('with files tried, the place to go on is named', () => {
  expect(
    whyNot({ error: 'no_source', tried: 3 }, readMessages, { episode: false }),
  ).toMatch(/ nesta TV\. Tente no celular ou no computador\.$/)
})
