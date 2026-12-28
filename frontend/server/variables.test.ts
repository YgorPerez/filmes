// The site's variables, checked as the server starts (#3492): what starts today still starts, and a wrong value stops it
// by its name.
import { generateKeyPairSync, randomBytes } from 'node:crypto'
import { globSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vite-plus/test'
import { appEnv } from '../scripts/anon-copy.ts'
import { checkVariables, VARIABLES } from './variables.server'

const FRONTEND = join(import.meta.dirname, '..')

const key = (type: 'pkcs8' | 'sec1', namedCurve = 'P-256') =>
  generateKeyPairSync('ec', { namedCurve })
    .privateKey.export({ format: 'der', type })
    .toString('base64')

/** The message of the server that did not start with `env`. */
function refusal(env: Record<string, string>) {
  try {
    checkVariables(env)
  } catch (error) {
    // All an error can show, its cause and its fields too.
    return `${(error as Error).stack}\n${JSON.stringify(error, Object.getOwnPropertyNames(error))}`
  }
  throw new Error('the server started')
}

describe('the server starts as today', () => {
  test.each<[string, Record<string, string | undefined>]>([
    ['with none of them, as `pnpm dev` and the CI do', {}],
    ['on the anonymous copy', appEnv({}, '/tmp/copy', 4391)],
    [
      'with each one blank',
      Object.fromEntries(Object.keys(VARIABLES).map((name) => [name, ''])),
    ],
    [
      'with what the deploy writes',
      {
        APP_ORIGIN: 'https://finder.temestudo.cloud',
        FILMES_FAILURE_REPORTS: 'on',
        FILMES_COMET_URL: 'http://filmes-comet:8000/',
        FILMES_MEDIAFUSION_URL: 'http://filmes-mediafusion:8000/',
        FILMES_TORRENTIO_URL: 'https://torrentio.test/options=a%7Cb/',
        FILMES_CAST_RECEIVER: '0A1B2C3D',
        FILMES_VAPID_CHAVE: key('pkcs8'),
      },
    ],
    [
      'with odd values that work',
      {
        APP_ORIGIN: ' https://finder.test/ ',
        FILMES_VAPID_CHAVE: ` ${key('pkcs8')}\n`,
        FILMES_TRAKT_TOKEN_KEY: randomBytes(32).toString('base64url'),
        FILMES_PLAYBACK_SOURCES: 'null',
        FILMES_DEEPL_URL: 'http://localhost:4000/deepl/',
        FILMES_CONNECTIONS_OFF: ' trakt , kitsu,',
      },
    ],
    [
      'with values that only turn something off or are skipped',
      {
        FILMES_FAILURE_REPORTS: 'off',
        FILMES_SEED_SCRAPE: 'yes',
        FILMES_APP_CERTIFICATES: 'not a certificate',
        // Read only on a local origin.
        GOOGLE_STUB_ORIGIN: 'nowhere',
        FILMES_SOURCE_MAPS: '/not/there',
      },
    ],
    [
      'with a wrong one of the engine, which says so itself',
      { FILMES_HOJE: 'yesterday', FILMES_DATA_STORE: 'paper' },
    ],
  ])('%s', (_, env) => {
    const before = { ...env }
    expect(() => checkVariables(env)).not.toThrow()
    expect(env).toEqual(before)
  })
})

describe('the server does not start', () => {
  test.each([
    ['APP_ORIGIN', 'finder.secret.test'],
    ['APP_ORIGIN', 'ftp://finder.secret.test'],
    ['FILMES_VAPID_CHAVE', 'c2VjcmV0'],
    ['FILMES_VAPID_CHAVE', key('sec1')],
    ['FILMES_VAPID_CHAVE', key('pkcs8', 'P-384')],
    ['FILMES_TRAKT_TOKEN_KEY', randomBytes(32).toString('hex')],
    ['FILMES_TORRENTIO_URL', 'https://torrentio.test/secret'],
    ['FILMES_BRAZUCA_URL', '"https://brazuca.test/secret/"'],
    ['FILMES_COMET_URL', 'filmes-comet:8000/secret/'],
    ['FILMES_MEDIAFUSION_URL', 'secret'],
    ['FILMES_MEDIAFUSION_PUBLIC_URL', 'https://mediafusion.test/?key=secret'],
    ['FILMES_CONNECTIONS_OFF', 'trakt,secret'],
    ['FILMES_CAST_RECEIVER', 'secret'],
    ['FILMES_CAST_RECEIVER', '0a1b2c3d'],
    ['FILMES_DEBRID_URL', 'secret'],
    ['FILMES_DEEPL_URL', 'secret'],
    ['FILMES_OPENSUBTITLES_URL', 'secret'],
    ['FILMES_PLAYBACK_SOURCES', '[{"url":"https://secret.test"'],
  ])('with a wrong %s, named without its value', (name, value) => {
    const said = refusal({ [name]: value })
    expect(said).toContain(`${name} is not `)
    expect(said).not.toContain(value)
    expect(said).not.toContain('secret')
  })

  test('and names every wrong one at once, and no other', () => {
    const said = refusal({
      APP_ORIGIN: 'finder',
      FILMES_COMET_URL: 'comet',
      GOOGLE_CLIENT_SECRET: 'fine',
    })
    expect(said).toContain('APP_ORIGIN')
    expect(said).toContain('FILMES_COMET_URL')
    expect(said).not.toContain('GOOGLE_CLIENT_SECRET')
  })
})

test('each variable the server reads is described, and no other', () => {
  const read = new Set<string>()
  for (const file of globSync(['server/**/*.ts', 'src/**/*.{ts,tsx}'], {
    cwd: FRONTEND,
  })) {
    if (/\.test\.tsx?$|variables\.server\.ts$/.test(file)) continue
    // `import.meta.env` is the build's.
    const code = readFileSync(join(FRONTEND, file), 'utf8').matchAll(
      /(?<!import\.meta\.)\benv\??\.([A-Z][A-Z0-9_]+)/g,
    )
    for (const [, name] of code) read.add(name!)
  }
  expect([...read].sort()).toEqual(Object.keys(VARIABLES).sort())
})
