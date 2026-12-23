import assert from 'node:assert/strict'
import { test } from 'node:test'
import { browserOf } from './web-failure-report.ts'

const AGENTS: [agent: string, (string | undefined)[]][] = [
  [
    'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36',
    ['chrome', '143.0', 'blink', 'linux', undefined],
  ],
  [
    'Mozilla/5.0 (Linux; Android 16; K) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/29.0 Chrome/136.0.0.0 Mobile Safari/537.36',
    ['samsung', '29.0', 'blink', 'android', '16'],
  ],
  [
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36 Edg/143.0.3650.75',
    ['edge', '143.0', 'blink', 'windows', '10.0'],
  ],
  [
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/143.0.7499.92 Mobile/15E148 Safari/604.1',
    ['chrome', '143.0', 'webkit', 'ios', '18.5'],
  ],
  [
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Safari/605.1.15',
    ['safari', '26.1', 'webkit', 'macos', '10.15'],
  ],
  [
    'Mozilla/5.0 (X11; Linux x86_64; rv:145.0) Gecko/20100101 Firefox/145.0',
    ['firefox', '145.0', 'gecko', 'linux', undefined],
  ],
  ['curl/8', [undefined, undefined, undefined, undefined, undefined]],
]

void test('a user agent says the browser, its engine and the system', () => {
  for (const [
    agent,
    [browser, browserVersion, engine, system, version],
  ] of AGENTS)
    assert.deepEqual(browserOf(agent), {
      browser,
      browserVersion,
      engine,
      system,
      systemVersion: version,
    })
})

void test('Brave says who it is beside the user agent of Chrome', () => {
  const { browser, browserVersion, engine } = browserOf(
    'Chrome/143.0.0.0',
    true,
  )
  assert.deepEqual(
    [browser, browserVersion, engine],
    ['brave', '143.0', 'blink'],
  )
})
