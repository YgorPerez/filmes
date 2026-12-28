// An agent's login on the site (#4069), against the app's own login (`test/mcp-app.ts`).

import { existsSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it, onTestFinished } from 'vite-plus/test'
import { useFixture } from '../../packages/engine/test/fixture.ts'
import { App, ORIGIN } from '../test/mcp-app'
import { deviceLogin, load } from './mcp-token.ts'
import { siteLogin } from './site-login.ts'

function terminal(app: App) {
  onTestFinished(() => {
    process.exitCode = undefined
  })
  const run = async (...argv: string[]) => {
    app.out.length = 0
    app.err.length = 0
    process.exitCode = undefined
    await siteLogin(argv, app.authorizing())
    return { out: app.out.join('\n'), err: app.err.join('\n') }
  }
  return { app, file: app.file, run }
}

it('signs a browser in once the Dono confirms the code, and leaves nothing after the end', async () => {
  const { app, file, run } = terminal(new App(useFixture()))
  const { out } = await run('login', file)
  expect(out).toMatch(/oauth\/device\?user_code=[B-Z]{4}-[B-Z]{4}/)
  expect(out).toContain('Autorizado.')
  expect(statSync(file).mode & 0o777).toBe(0o600)
  const tokens = load(file)!
  expect(out).not.toContain(tokens.access_token)
  expect(out).not.toContain(tokens.refresh_token)

  const { out: url } = await run('link', file, '/para-ver')
  expect(url.startsWith(`${ORIGIN}/auth/app?chave=`)).toBe(true)
  const opened = await app.fetch(url)
  expect(opened.headers.get('location')).toBe('/para-ver')
  expect(opened.headers.get('set-cookie')).toBeTruthy()

  // Only the site: the MCP refuses it.
  expect(
    await app.status({ Authorization: `Bearer ${tokens.access_token}` }),
  ).toBe(403)

  expect((await run('end', file)).out).toBe('Acesso encerrado.')
  expect(existsSync(file)).toBe(false)
  await expect(
    app.auth.oauth!.verifyAccessToken(tokens.access_token),
  ).rejects.toThrow(/invalid or expired/)
})

it('confirms a code this agent asked for, and only for the app it names', async () => {
  const { app, file, run } = terminal(new App(useFixture()))
  await run('login', file)
  let shown = (_code: string) => {}
  const code = new Promise<string>((resolve) => (shown = resolve))
  const io = app.io(async () => {
    await new Promise((resolve) => setImmediate(resolve))
  })
  const asked = deviceLogin(
    {
      ...io,
      print: (line) => shown(/^Código: (\S+)/m.exec(line)![1]!),
    },
    { client: 'Celular de teste', scope: 'finder' },
  )

  const { err } = await run('approve', file, await code, 'Outro aplicativo')
  expect(err).toContain('not confirmed')
  expect(process.exitCode).toBe(1)

  const { out } = await run('approve', file, await code, 'Celular de teste')
  expect(out).toBe('Confirmado.')
  expect((await asked).access_token).toBeTruthy()

  expect(
    (await run('approve', file, 'BBBB-BBBB', 'Celular de teste')).err,
  ).toContain('no code BBBB-BBBB waiting')
  expect((await run('approve', file, 'BBBB-BBBB')).err).toContain('Usage')
})

it('keeps one login a file, outside the repository, and the file until the site ended it', async () => {
  const { app, file, run } = terminal(new App(useFixture()))
  expect(
    (await run('login', join(import.meta.dirname, 'login.json'))).err,
  ).toContain('outside the repository')
  await run('login', file)
  expect((await run('login', file)).err).toContain('end it first')

  app.err.length = 0
  await siteLogin(['end', file], {
    ...app.io(),
    fetch: (async () => new Response(null, { status: 502 })) as typeof fetch,
  })
  expect(app.err.join()).toContain('502')
  expect(process.exitCode).toBe(1)
  expect(existsSync(file)).toBe(true)
})

it('says how to use it, and that there is no login', async () => {
  const { file, run } = terminal(new App(useFixture()))
  expect((await run('login')).err).toContain('Usage')
  expect(process.exitCode).toBe(2)
  expect((await run('link', file, '/')).err).toContain('no login')
  expect((await run('end', file)).err).toContain('no login')
})
